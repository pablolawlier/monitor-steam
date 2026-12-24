// Histórico leve do jogador (uma chamada), rank e companhia.

import { remember } from "../responseCache.js";
import { DAY, UpstreamNotFound, deadlockGet, numField, rowsOf } from "./client.js";
import { currentSeason } from "./window.js";

export interface PlayerMatch {
  id: number;
  /** Unix seconds. */
  t: number;
  heroId: number;
  mode: "normal" | "ranked" | "brawl";
  won: boolean;
  k: number;
  d: number;
  a: number;
  souls: number;
  lastHits: number;
  denies: number;
  durationS: number;
  /** Rank com que entrou na partida (tier*10 + subrank), só em ranqueada. */
  badge: number | null;
  /** Pontos de rank ganhos ou perdidos. */
  delta: number | null;
}

/** Partidas públicas, mais recentes primeiro. Lobbies privados (match_mode
 *  2) e abandonos sem resultado ficam de fora. */
export async function fetchPlayerMatches(accountId: number): Promise<PlayerMatch[]> {
  const raw = rowsOf(await deadlockGet(`/v1/players/${accountId}/match-history`));
  return raw
    .filter((m) => m.match_mode !== 2 && (m.game_mode === 1 || m.game_mode === 4))
    .filter((m) => m.match_result === 0 || m.match_result === 1)
    .map((m): PlayerMatch => ({
      id: numField(m.match_id),
      t: numField(m.start_time),
      heroId: numField(m.hero_id),
      mode: m.game_mode === 4 ? "brawl" : m.match_mode === 4 ? "ranked" : "normal",
      won: m.match_result === m.player_team,
      k: numField(m.player_kills),
      d: numField(m.player_deaths),
      a: numField(m.player_assists),
      souls: numField(m.net_worth),
      lastHits: numField(m.last_hits),
      denies: numField(m.denies),
      durationS: numField(m.match_duration_s),
      badge: numField(m.ranked_display_badge) || null,
      delta: typeof m.ranked_delta === "number" ? m.ranked_delta : null,
    }))
    .filter((m) => m.id > 0 && m.t > 0)
    .sort((a, b) => b.id - a.id);
}

interface RankTier {
  tier: number;
  name: string;
  color: string | null;
  images: (string | null)[];
}

export function fetchRankTiers(): Promise<RankTier[]> {
  return remember("ranks", 7 * DAY, async () => {
    const tiers = rowsOf(await deadlockGet("/v1/assets/ranks")).map((r): RankTier => {
      const images = (r.images ?? {}) as Record<string, string | undefined>;
      return {
        tier: numField(r.tier),
        name: String(r.name ?? ""),
        color: typeof r.color === "string" ? r.color : null,
        images: [1, 2, 3, 4, 5, 6].map((n) => images[`small_subrank${n}_webp`] ?? null),
      };
    });
    if (tiers.length === 0) throw new Error("A API comunitária não devolveu os ranks.");
    return tiers;
  });
}

function fetchDistribution(): Promise<{ badge: number; players: number }[]> {
  return remember("rank-distribution", DAY, async () => {
    const season = await currentSeason();
    const rows = rowsOf(
      await deadlockGet(`/v1/players/rank/distribution?min_unix_timestamp=${season.start}`),
    ).map((r) => ({ badge: numField(r.badge), players: numField(r.players) }));
    if (rows.length === 0) throw new Error("Sem distribuição de ranks.");
    return rows.sort((a, b) => a.badge - b.badge);
  });
}

export interface PlayerResponse {
  available: boolean;
  error: string | null;
  matches: PlayerMatch[];
  /** Rank ao fim da última ranqueada; null se nunca jogou ranqueada. */
  badge: number | null;
  tiers: RankTier[];
  distribution: { badge: number; players: number }[];
  season: { name: string; start: number; end: number };
  updatedAt: string | null;
}

export async function handlePlayer(accountId: number): Promise<PlayerResponse> {
  const season = await currentSeason();
  try {
    const [matches, rank, tiers, distribution] = await Promise.all([
      fetchPlayerMatches(accountId),
      deadlockGet(`/v1/players/${accountId}/rank`).catch((e: unknown) => {
        if (e instanceof UpstreamNotFound) return null;
        throw e;
      }),
      fetchRankTiers().catch(() => []),
      fetchDistribution().catch(() => []),
    ]);
    return {
      available: matches.length > 0,
      error:
        matches.length > 0
          ? null
          : "A API comunitária do Deadlock ainda não tem partidas registradas pra esse perfil.",
      matches: matches.slice(0, 3000),
      badge: numField((rank as { badge?: number } | null)?.badge) || null,
      tiers,
      distribution,
      season,
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : "Não consegui buscar suas partidas agora.",
      matches: [],
      badge: null,
      tiers: [],
      distribution: [],
      season,
      updatedAt: null,
    };
  }
}

interface SocialRow {
  accountId: number;
  name: string;
  avatarUrl: string | null;
  matches: number;
  wins: number;
}

export interface SocialResponse {
  available: boolean;
  error: string | null;
  mates: SocialRow[];
  enemies: SocialRow[];
}

/** Quem mais joga com e contra a pessoa, no modo normal. */
export async function handleSocial(accountId: number): Promise<SocialResponse> {
  try {
    const top = async (path: string, idField: string, min: number) =>
      rowsOf(await deadlockGet(`/v1/players/${accountId}/${path}?game_mode=normal&min_matches_played=${min}`))
        .map((r) => ({
          accountId: numField(r[idField]),
          matches: numField(r.matches_played),
          wins: numField(r.wins),
        }))
        .filter((r) => r.accountId > 0 && r.accountId !== accountId)
        .sort((a, b) => b.matches - a.matches)
        .slice(0, 10);
    const [mates, enemies] = await Promise.all([
      top("mate-stats", "mate_id", 10),
      top("enemy-stats", "enemy_id", 5),
    ]);
    const ids = [...new Set([...mates, ...enemies].map((r) => r.accountId))];
    const profiles = new Map(
      (ids.length > 0
        ? rowsOf(await deadlockGet(`/v1/players/steam?account_ids=${ids.join(",")}`).catch(() => []))
        : []
      ).map((p) => [numField(p.account_id), p]),
    );
    const named = (r: { accountId: number; matches: number; wins: number }): SocialRow => {
      const p = profiles.get(r.accountId);
      return {
        ...r,
        name: typeof p?.personaname === "string" ? p.personaname : `Conta ${r.accountId}`,
        avatarUrl: typeof p?.avatarmedium === "string" ? p.avatarmedium : null,
      };
    };
    return { available: true, error: null, mates: mates.map(named), enemies: enemies.map(named) };
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : "Não consegui buscar com quem você joga agora.",
      mates: [],
      enemies: [],
    };
  }
}
