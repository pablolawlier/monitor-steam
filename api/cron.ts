// Monitor Steam — coleta diária (GET /api/cron, chamada pela Vercel).
//
// Grava o que nenhuma API devolve depois: pico de jogadores do Deadlock e,
// as horas de cada perfil (com STEAM_API_KEY ou a chave guardada na própria
// conta). Também envia os avisos.
// Pode rodar duas vezes no mesmo dia: cada dia é uma entrada só.

import { timingSafeEqual } from "node:crypto";
import { loadAlerts, saveAlerts, sendDiscord } from "../server/alerts.js";
import { USERS_SET, profilesKey, userKey, type AuthUser, type SyncedProfiles } from "../server/authlib.js";
import { UpstreamNotFound, deadlockGet, heroCatalog, steamIdToAccountId } from "../server/deadlock/client.js";
import { fetchNews } from "../server/deadlock/news.js";
import { fetchPlayerMatches, fetchRankTiers } from "../server/deadlock/player.js";
import { fetchConcurrent } from "../server/deadlock/world.js";
import { loadGoals } from "../server/goals.js";
import { recordHours, recordPeak } from "../server/history.js";
import { mapLimit, timeoutSignal, type VercelRequest, type VercelResponse } from "../server/http.js";
import { kvMGet, kvSMembers } from "../server/kv.js";
import { loadAccountSteamKey, loadStoredSteamKey } from "../server/steamKeys.js";
import { lastClosedWeek, weeklySummary } from "../server/weekly.js";

function authorized(req: VercelRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const header = req.headers?.authorization;
  if (!secret || typeof header !== "string") return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

interface Account {
  id: string;
  profiles: SyncedProfiles;
}

async function approvedAccounts(): Promise<Account[]> {
  const ids = await kvSMembers(USERS_SET);
  if (ids.length === 0) return [];
  const [users, profiles] = await Promise.all([
    kvMGet(...ids.map(userKey)),
    kvMGet(...ids.map(profilesKey)),
  ]);
  return ids.flatMap((id, i) => {
    const user = users[i] ? (JSON.parse(users[i]) as AuthUser) : null;
    const synced = profiles[i] ? (JSON.parse(profiles[i]) as SyncedProfiles) : null;
    return user?.status === "approved" && synced?.profiles ? [{ id, profiles: synced }] : [];
  });
}

async function collectHours(accounts: Account[]): Promise<number> {
  const envKey = process.env.STEAM_API_KEY?.trim();
  // Cada perfil só usa chaves das contas que o têm na lista.
  const owners = new Map<string, string[]>();
  for (const a of accounts) {
    for (const p of a.profiles.profiles) owners.set(p.steamId, [...(owners.get(p.steamId) ?? []), a.id]);
  }
  const accountKey = async (steamId: string, ids: string[]): Promise<string | null> => {
    for (const id of ids) {
      const key = (await loadStoredSteamKey(id, steamId)) ?? (await loadAccountSteamKey(id));
      if (key) return key;
    }
    return null;
  };
  const saved = await mapLimit([...owners].slice(0, 200), 4, async ([steamId, ids]) => {
    try {
      const key = envKey || (await accountKey(steamId, ids));
      if (!key) return false;
      const qs = new URLSearchParams({ key, steamid: steamId, include_played_free_games: "1" });
      const res = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?${qs}`, {
        signal: timeoutSignal(10000),
      });
      if (!res.ok) return false;
      const json = (await res.json()) as {
        response?: { games?: { playtime_forever?: number; playtime_2weeks?: number }[] };
      };
      const games = json.response?.games;
      if (!games) return false; // perfil privado: não inventa um zero
      await recordHours(steamId, {
        totalMinutes: games.reduce((sum, g) => sum + (g.playtime_forever ?? 0), 0),
        minutes2weeks: games.reduce((sum, g) => sum + (g.playtime_2weeks ?? 0), 0),
        gameCount: games.length,
        level: null,
      });
      return true;
    } catch {
      return false;
    }
  });
  return saved.filter(Boolean).length;
}

async function sendAlerts(accounts: Account[]): Promise<number> {
  const news = await fetchNews().catch(() => []);
  const tiers = await fetchRankTiers().catch(() => []);
  const rankName = (badge: number): string =>
    `${tiers.find((t) => t.tier === Math.floor(badge / 10))?.name ?? "Rank"} ${badge % 10}`;
  const week = lastClosedWeek();
  const sent = await mapLimit(accounts, 4, async (account) => {
    try {
      const settings = await loadAlerts(account.id);
      if (!settings) return 0;
      const next = { ...settings };
      const lines: string[] = [];
      if (settings.news) {
        const fresh = news.filter((n) => n.date > settings.newsSince);
        lines.push(...fresh.slice(0, 5).map((n) => `**${n.title}**\n<${n.url}>`));
        if (fresh[0]) next.newsSince = fresh[0].date;
      }
      const profile =
        account.profiles.profiles.find((p) => p.id === account.profiles.activeId) ?? account.profiles.profiles[0];
      // Uma coleta que falhou na segunda sai na noite seguinte.
      const weekDue = settings.weekly === true && (settings.weekSent ?? "") < week;
      if (profile && (settings.rank || weekDue)) {
        const accountId = steamIdToAccountId(profile.steamId);
        const raw = await deadlockGet(`/v1/players/${accountId}/rank`).catch(() => null);
        const badge = (raw as { badge?: number } | null)?.badge;
        if (weekDue) {
          const matches = await fetchPlayerMatches(accountId).catch((e: unknown) => (e instanceof UpstreamNotFound ? [] : null));
          if (matches) {
            const heroes = await heroCatalog().catch(() => null);
            const summary = weeklySummary({
              week,
              name: profile.name,
              matches,
              badge: badge || null,
              goals: await loadGoals(account.id, profile.steamId),
              heroName: (id) => heroes?.get(id)?.name ?? `Herói ${id}`,
              rankName,
            });
            // Na frente: se a mensagem passar do limite, o corte é nas notícias.
            if (summary) lines.unshift(summary);
            next.weekSent = week;
          }
        }
        if (settings.rank && badge) {
          const last = settings.lastRank;
          if (last && last.steamId === profile.steamId && last.badge !== badge) {
            lines.push(
              `${badge > last.badge ? "Subiu" : "Caiu"} de rank: ${rankName(last.badge)} → **${rankName(badge)}** (${profile.name})`,
            );
          }
          next.lastRank = { steamId: profile.steamId, badge };
        }
      }
      // Se o envio falhar, o estado antigo fica e o aviso tenta amanhã.
      if (lines.length > 0 && !(await sendDiscord(settings.webhook, lines.join("\n\n")))) return 0;
      if (JSON.stringify(next) !== JSON.stringify(settings)) await saveAlerts(account.id, next);
      return lines.length > 0 ? 1 : 0;
    } catch {
      return 0;
    }
  });
  return sent.reduce<number>((a, b) => a + b, 0);
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  if (!authorized(req)) {
    res.status(401).json({ error: { code: "not_authenticated", message: "Só a Vercel chama esta rota." } });
    return;
  }
  try {
    const accounts = await approvedAccounts();
    const [peak, profiles, alerts] = await Promise.all([
      fetchConcurrent().then((c) => recordPeak(c.peak24h)).then(() => true, () => false),
      collectHours(accounts),
      sendAlerts(accounts),
    ]);
    res.status(peak ? 200 : 502).json({ peak, profiles, alerts });
  } catch {
    res.status(500).json({ error: { code: "internal_error", message: "A coleta diária falhou." } });
  }
}
