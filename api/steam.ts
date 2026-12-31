// Monitor Steam (standalone) — Steam Web API endpoint.
//
// Vercel Serverless Function (Node runtime, TypeScript, zero runtime
// dependencies — only native fetch). POST /api/steam with a JSON body
// `{ op, ... }`. Hours, profile and achievements are always read live; only
// store metadata (genres, description…) is cached, for days.
//
// Key resolution (in this order): `apiKey` from the request body, then
// the account's stored key for that steamId (server/steamKeys.ts —
// AES-256-GCM in Redis, never in plaintext), then
// `process.env.STEAM_API_KEY`, then any other key stored on the same account
// (friends, vanity names). The key is NEVER logged and NEVER returned
// in any response. The stored key is always scoped to the logged-in
// account: one user's stored key is never used for another user's data.
//
// Ops:
//   { op: "dashboard", steamId, apiKey? }     — profile + library + art URLs
//     (GetOwnedGames only: the library is the games the account owns)
//   { op: "achievements", steamId, appid, apiKey? }
//   { op: "achievements-hub", steamId, appids, apiKey? } — per-game
//     achievements for the "Caça-conquistas" hub (top games by hours)
//   { op: "achievements-progress", steamId, appids, apiKey? } — só quantas
//     conquistas de quantas, para varrer a biblioteca em lotes de 40
//   { op: "resolve", input, apiKey? }          — link / SteamID64 / vanity -> steamId
//   { op: "friends", steamId, apiKey? }        — lista de amigos do perfil
//     (GetFriendList + GetPlayerSummaries em lotes de até 100)
//
// Art is returned as DIRECT Steam CDN URLs (the CDN sends
// `Access-Control-Allow-Origin: *` and the card canvas uses
// `img.crossOrigin = "anonymous"`), never downloaded or proxied.
// Primary host is cdn.cloudflare.steamstatic.com; the akamai host
// (shared.akamai.steamstatic.com) is the client-side fallback on img
// error — see docs/API-CONTRACT.md and client/src/api.ts
// `steamArtFallbacks()`.

const API = "https://api.steampowered.com";
const STORE_API = "https://store.steampowered.com/api/appdetails";

// O app inteiro fica atrás do login: sem sessão aprovada, nem o
// dashboard nem o resolve respondem (ver docs/AUTH-ARCHITECTURE.md).
import { AuthApiError, requireSession, type AuthUser } from "../server/authlib.js";
import { loadAccountSteamKey, loadStoredSteamKey, pickSteamApiKey } from "../server/steamKeys.js";

import {
  ApiError,
  isTimeoutError,
  mapLimit,
  timeoutSignal,
  type VercelRequest,
  type VercelResponse,
} from "../server/http.js";
import { recordHours } from "../server/history.js";
import { remember } from "../server/responseCache.js";

function badRequest(code: string, message: string): ApiError {
  return new ApiError(400, code, message);
}

// ---------------------------------------------------------------------------
// Steam API shapes (only the fields we use)
// ---------------------------------------------------------------------------

interface PlayerSummary {
  steamid: string;
  personaname: string;
  avatarfull?: string;
  profileurl?: string;
  personastate?: number;
  gameextrainfo?: string;
  gameid?: string;
  loccountrycode?: string;
  timecreated?: number;
  lastlogoff?: number;
  communityvisibilitystate?: number;
}

interface OwnedGame {
  appid: number;
  name?: string;
  playtime_forever?: number;
  playtime_2weeks?: number;
  rtime_last_played?: number;
}

async function steamGet(
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API}${path}?${qs}`, { signal });
  if (res.status === 401 || res.status === 403) {
    // The task contract fixes this message: the client shows "chave inválida".
    throw new ApiError(401, "invalid_api_key", "chave inválida");
  }
  if (res.status === 429) {
    throw new ApiError(
      429,
      "steam_rate_limited",
      "A Steam limitou as requisições por agora. Tenta de novo em alguns minutos.",
    );
  }
  if (!res.ok) {
    throw new ApiError(
      502,
      "steam_error",
      `A Steam respondeu com erro ${res.status}. Tenta atualizar de novo.`,
    );
  }
  return (await res.json()) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Art URLs — direct Steam CDN, cloudflare first, akamai as fallback.
// The original app downloaded these into blob storage; here the client
// loads them straight from the CDN (CORS: Access-Control-Allow-Origin: *).
// ---------------------------------------------------------------------------

function capsuleUrl(appid: number): string {
  // _2x is a real 600x900; the plain file is only 300x450.
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`;
}

function heroUrl(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_hero.jpg`;
}

export function steamArtFallbackUrls(appid: number): { capsule: string[]; hero: string[] } {
  return {
    capsule: [
      capsuleUrl(appid),
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`,
    ],
    hero: [
      heroUrl(appid),
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_hero.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`,
    ],
  };
}

// ---------------------------------------------------------------------------
// Shared response shapes (mirror the original getDashboard zod schemas
// in server/src/actions.ts — same field names, same types).
// ---------------------------------------------------------------------------

interface DashboardGame {
  appid: number;
  name: string;
  playtimeForever: number;
  playtime2weeks: number;
  rtimeLastPlayed: number | null;
  capsuleUrl: string | null;
  heroUrl: string | null;
  genres: string[];
  shortDescription: string | null;
  metacritic: number | null;
  releaseDate: string | null;
  isFree: boolean | null;
  achievementsUnlocked: number | null;
  achievementsTotal: number | null;
}

interface DashboardSnapshot {
  day: string;
  totalMinutes: number;
  minutes2weeks: number;
  gameCount: number;
  level: number | null;
}

interface RefreshStatus {
  key: string;
  asOf: string | null;
  attemptedAt: string | null;
  running: boolean;
  late: boolean;
  runningUntil: string | null;
  error: string | null;
  items: Record<string, { asOf: string | null; error: string | null }>;
}

function freshStatus(nowIso: string): RefreshStatus {
  // No server cache in the standalone app: every dashboard call is a
  // fresh read, so the status always reports "just updated, no error".
  return {
    key: "steam",
    asOf: nowIso,
    attemptedAt: nowIso,
    running: false,
    late: false,
    runningUntil: null,
    error: null,
    items: {},
  };
}

// ---------------------------------------------------------------------------
// Key + input resolution
// ---------------------------------------------------------------------------

/**
 * Resolução centralizada da chave (ver docs/API-CONTRACT.md):
 * apiKey explícita no corpo → chave guardada da conta da sessão para
 * aquele steamId → STEAM_API_KEY do ambiente → qualquer outra chave
 * guardada da mesma conta. O último passo atende quem não tem chave
 * própria: um amigo na comparação ou o `resolve` de um nome vanity, que
 * ainda não tem steamId. Nunca loga o valor.
 */
async function resolveApiKey(
  bodyApiKey: unknown,
  steamId: string | null,
  user: AuthUser,
): Promise<string | null> {
  const explicit =
    typeof bodyApiKey === "string" && bodyApiKey.trim() !== "" ? bodyApiKey.trim() : null;
  let stored: string | null = null;
  if (steamId) {
    // Falha ao ler o Redis não pode derrubar a chamada: a env ainda
    // pode resolver. O load já devolve null sem segredo.
    stored = await loadStoredSteamKey(user.id, steamId).catch(() => null);
  }
  const envKey = process.env.STEAM_API_KEY;
  const env = envKey && envKey.trim() !== "" ? envKey.trim() : null;
  return pickSteamApiKey(explicit, stored, env) ?? (await loadAccountSteamKey(user.id));
}

function requireApiKey(
  bodyApiKey: unknown,
  steamId: string | null,
  user: AuthUser,
): Promise<string> {
  return resolveApiKey(bodyApiKey, steamId, user).then((key) => {
    if (!key) {
      throw new ApiError(
        400,
        "missing_api_key",
        "Falta a chave da API da Steam: informa apiKey no corpo da requisição, salva uma chave na sua conta ou configura STEAM_API_KEY no servidor.",
      );
    }
    return key;
  });
}

function requireSteamId(value: unknown): string {
  if (typeof value !== "string" || !/^\d{17}$/.test(value.trim())) {
    throw badRequest(
      "invalid_steamid",
      "Informa um SteamID64 válido (17 dígitos). Usa o op \"resolve\" para converter um link ou nome vanity.",
    );
  }
  return value.trim();
}

async function resolveSteamId(input: string, apiKey: string): Promise<string> {
  const trimmed = input.trim();
  const profilesMatch = trimmed.match(/profiles\/(\d{17})/);
  if (profilesMatch?.[1]) return profilesMatch[1];
  if (/^\d{17}$/.test(trimmed)) return trimmed;
  const idMatch = trimmed.match(/\/id\/([^/?#]+)/);
  const vanity = (idMatch?.[1] ?? trimmed.replace(/^@/, "")).trim();
  if (!vanity || vanity.includes("/") || vanity.includes(".")) {
    throw badRequest(
      "unrecognized_profile",
      "Não reconheci esse perfil. Cola o link steamcommunity.com/profiles/… ou /id/…",
    );
  }
  const res = await steamGet(
    "/ISteamUser/ResolveVanityURL/v1/",
    { key: apiKey, vanityurl: vanity },
    timeoutSignal(15000),
  );
  const response = res.response as { success?: number; steamid?: string } | undefined;
  if (response?.success !== 1 || !response.steamid) {
    throw new ApiError(404, "vanity_not_found", `Não achei nenhum perfil Steam com o nome "${vanity}".`);
  }
  return response.steamid;
}

// ---------------------------------------------------------------------------
// op: dashboard
// ---------------------------------------------------------------------------

interface DashboardResponse {
  configured: boolean;
  steamId: string | null;
  /** True when the profile is not public (communityvisibilitystate != 3). */
  isPrivate: boolean;
  profile: {
    personaName: string;
    avatarUrl: string | null;
    profileUrl: string | null;
    personaState: number;
    currentAppid: number | null;
    currentGameName: string | null;
    level: number | null;
    country: string | null;
    timeCreated: number | null;
    lastLogoff: number | null;
    updatedAt: string;
  } | null;
  games: DashboardGame[];
  /** Daily history kept in Redis (server/history.ts), one entry per day. */
  snapshots: DashboardSnapshot[];
  /** Alias of `snapshots` (same content), kept for the standalone contract. */
  daily: DashboardSnapshot[];
  status: RefreshStatus;
}

type StoreMeta = Pick<
  DashboardGame,
  "genres" | "shortDescription" | "metacritic" | "releaseDate" | "isFree"
>;

/** Store page details, kept for 7 days; null when the store has none. */
async function storeMeta(appid: number): Promise<StoreMeta | null> {
  try {
    const kept = await remember(`store:${appid}`, 7 * 24 * 60 * 60, async () => {
      const res = await fetch(`${STORE_API}?appids=${appid}&l=portuguese&cc=BR`, {
        signal: timeoutSignal(15000),
      });
      if (!res.ok) throw new Error(`Loja da Steam: erro ${res.status}`);
      const json = (await res.json()) as Record<
        string,
        {
          success?: boolean;
          data?: {
            genres?: { description?: string }[];
            short_description?: string;
            metacritic?: { score?: number };
            release_date?: { date?: string };
            is_free?: boolean;
          };
        }
      >;
      const d = json[String(appid)]?.data;
      // "No page" is a stable answer too, so it is kept as well.
      return {
        meta: d
          ? {
              genres: (d.genres ?? []).map((x) => x.description).filter((x): x is string => Boolean(x)),
              shortDescription: d.short_description ?? null,
              metacritic: d.metacritic?.score ?? null,
              releaseDate: d.release_date?.date ?? null,
              isFree: d.is_free ?? null,
            }
          : null,
      };
    });
    return kept.meta;
  } catch {
    return null; // metadata is enrichment only
  }
}

async function handleDashboard(body: Record<string, unknown>, user: AuthUser): Promise<DashboardResponse> {
  const steamId = requireSteamId(body.steamId);
  const apiKey = await requireApiKey(body.apiKey, steamId, user);
  const nowIso = new Date().toISOString();
  const signal = timeoutSignal(25000);

  const [summaries, owned, levelRes] = await Promise.all([
    steamGet("/ISteamUser/GetPlayerSummaries/v2/", { key: apiKey, steamids: steamId }, signal),
    steamGet(
      "/IPlayerService/GetOwnedGames/v1/",
      {
        key: apiKey,
        steamid: steamId,
        include_appinfo: "1",
        include_played_free_games: "1",
        format: "json",
      },
      signal,
    ),
    steamGet("/IPlayerService/GetSteamLevel/v1/", { key: apiKey, steamid: steamId }, signal).catch(
      () => ({}) as Record<string, unknown>,
    ),
  ]);

  const players = (summaries.response as { players?: PlayerSummary[] } | undefined)?.players ?? [];
  const player = players[0];
  if (!player) {
    throw new ApiError(
      404,
      "profile_not_found",
      "A Steam não encontrou esse perfil. Confere o link e se o perfil é público.",
    );
  }

  const level = (levelRes.response as { player_level?: number } | undefined)?.player_level ?? null;
  const currentAppid = player.gameid ? Number(player.gameid) || null : null;
  const isPrivate = player.communityvisibilitystate !== 3;

  const profile = {
    personaName: player.personaname,
    avatarUrl: player.avatarfull ?? null,
    profileUrl: player.profileurl ?? null,
    personaState: player.personastate ?? 0,
    currentAppid,
    currentGameName: player.gameextrainfo ?? null,
    level,
    country: player.loccountrycode ?? null,
    timeCreated: player.timecreated ?? null,
    lastLogoff: player.lastlogoff ?? null,
    updatedAt: nowIso,
  };

  // Private profile: return what we have with isPrivate: true and no
  // games, so the client shows a warning instead of inventing numbers.
  if (isPrivate) {
    return {
      configured: true,
      steamId,
      isPrivate: true,
      profile,
      games: [],
      snapshots: [],
      daily: [],
      status: freshStatus(nowIso),
    };
  }

  const ownedResponse = owned.response as { game_count?: number; games?: OwnedGame[] } | undefined;
  if (!ownedResponse || ownedResponse.game_count === undefined) {
    throw new ApiError(
      403,
      "library_not_public",
      "A Steam não liberou sua biblioteca. Deixa \"Detalhes do jogo\" público nas configurações de privacidade do perfil.",
    );
  }

  const ownedGames = (ownedResponse.games ?? []).filter((g) => g.appid > 0);
  const games: DashboardGame[] = ownedGames.map((g) => ({
    appid: g.appid,
    name: g.name ?? `App ${g.appid}`,
    playtimeForever: g.playtime_forever ?? 0,
    playtime2weeks: g.playtime_2weeks ?? 0,
    rtimeLastPlayed: g.rtime_last_played ? g.rtime_last_played : null,
    // Direct CDN URLs for every game (no blob-storage budget to respect
    // here); the client falls back to the akamai host on img error.
    capsuleUrl: capsuleUrl(g.appid),
    heroUrl: heroUrl(g.appid),
    genres: [],
    shortDescription: null,
    metacritic: null,
    releaseDate: null,
    isFree: null,
    achievementsUnlocked: null,
    achievementsTotal: null,
  }));
  // Same order the original served: most hours first.
  games.sort((a, b) => b.playtimeForever - a.playtimeForever);

  // Store metadata (genres, description…) for the most relevant games.
  // Best-effort: failures just leave the fields empty.
  const needMeta = games
    .slice()
    .sort((a, b) => b.playtime2weeks - a.playtime2weeks || b.playtimeForever - a.playtimeForever)
    .slice(0, 24);
  await mapLimit(needMeta, 6, async (g) => {
    const meta = await storeMeta(g.appid);
    if (meta) Object.assign(g, meta);
  });

  // The day's hours, kept on the server so every device sees the same history.
  const daily = await recordHours(steamId, {
    totalMinutes: games.reduce((sum, g) => sum + g.playtimeForever, 0),
    minutes2weeks: games.reduce((sum, g) => sum + g.playtime2weeks, 0),
    gameCount: games.length,
    level,
  }).catch(() => []);

  return {
    configured: true,
    steamId,
    isPrivate: false,
    profile,
    games,
    snapshots: daily,
    daily,
    status: freshStatus(nowIso),
  };
}

// ---------------------------------------------------------------------------
// op: achievements
// ---------------------------------------------------------------------------

interface AchievementsResponse {
  appid: number;
  unlocked: number | null;
  total: number | null;
  recent: { name: string; iconUrl: string | null; unlockTime: number }[];
  error: string | null;
}

async function handleAchievements(body: Record<string, unknown>, user: AuthUser): Promise<AchievementsResponse> {
  const steamId = requireSteamId(body.steamId);
  const apiKey = await requireApiKey(body.apiKey, steamId, user);
  const appid = Number(body.appid);
  if (!Number.isInteger(appid) || appid <= 0) {
    throw badRequest("invalid_appid", "Informa um appid válido (número inteiro positivo).");
  }
  const signal = timeoutSignal(20000);

  const [playerRes, schemaRes] = await Promise.all([
    steamGet("/ISteamUserStats/GetPlayerAchievements/v1/", {
      key: apiKey,
      steamid: steamId,
      appid: String(appid),
      l: "portuguese",
    }, signal).catch(() => null),
    steamGet("/ISteamUserStats/GetSchemaForGame/v2/", {
      key: apiKey,
      appid: String(appid),
      l: "portuguese",
    }, signal).catch(() => ({}) as Record<string, unknown>),
  ]);

  if (playerRes === null) {
    // Steam answers 403 here when the profile's game details are not
    // public enough for stats, even when the library itself is readable.
    return {
      appid,
      unlocked: null,
      total: null,
      recent: [],
      error:
        "A Steam não liberou as conquistas deste perfil. Confere se \"Detalhes do jogo\" está público nas configurações de privacidade.",
    };
  }

  const playerstats = playerRes.playerstats as
    | {
        success?: boolean;
        error?: string;
        achievements?: { apiname: string; achieved: number; unlocktime: number }[];
      }
    | undefined;

  if (!playerstats?.success || !playerstats.achievements) {
    const raw = playerstats?.error ?? "";
    const error = /no stats/i.test(raw)
      ? "Este jogo não tem conquistas na Steam."
      : "Não consegui ler as conquistas deste jogo (perfil privado ou jogo sem estatísticas).";
    return { appid, unlocked: null, total: null, recent: [], error };
  }

  const achievements = playerstats.achievements;
  const unlockedList = achievements.filter((a) => a.achieved === 1);
  const unlocked = unlockedList.length;
  const total = achievements.length;

  const schemaAchievements =
    (
      schemaRes.game as
        | {
            availableGameStats?: {
              achievements?: { name: string; displayName?: string; icon?: string }[];
            };
          }
        | undefined
    )?.availableGameStats?.achievements ?? [];
  const schemaByName = new Map(schemaAchievements.map((a) => [a.name, a]));

  const recentRaw = [...unlockedList].sort((a, b) => b.unlocktime - a.unlocktime).slice(0, 5);
  const recent = recentRaw.map((a) => {
    const meta = schemaByName.get(a.apiname);
    return {
      name: meta?.displayName ?? a.apiname,
      // Direct Steam CDN icon URL (the original downloaded it to blobs).
      iconUrl: meta?.icon ?? null,
      unlockTime: a.unlocktime,
    };
  });

  return { appid, unlocked, total, recent, error: null };
}

// ---------------------------------------------------------------------------
// op: achievements-hub — full achievement data for the "Caça-conquistas"
// hub: per game, every achievement with name/description/icons (schema),
// unlocked state + unlock time (player), and global unlock % (rarity).
// The client sends the top games by hours (max 20): one GetPlayerAchievements
// + one GetSchemaForGame + one GetGlobalAchievementPercentagesForApp per
// game, fetched 4 games at a time. GetGlobalAchievementPercentagesForApp
// needs no key (Steam docs); the other two do. A game that fails (no
// achievements, stats not public) comes back with `error` instead of
// failing the whole hub — the client shows it in the coverage note.
// ---------------------------------------------------------------------------

interface HubAchievement {
  apiname: string;
  displayName: string;
  description: string | null;
  iconUrl: string | null;
  iconGrayUrl: string | null;
  achieved: boolean;
  unlockTime: number | null;
  /** Global unlock % (0–100), or null when Steam didn't return it. */
  globalPct: number | null;
}

interface HubGame {
  appid: number;
  name: string;
  unlocked: number;
  total: number;
  error: string | null;
  achievements: HubAchievement[];
}

interface AchievementsHubResponse {
  games: HubGame[];
  /** Games with achievement data (error === null). */
  covered: number;
  /** Appids requested by the client. */
  requested: number;
}

// Nome de um app via appdetails da loja (sem chave). Best-effort: usado
// só para jogos sem dados de conquistas, cujo schema não devolve nome
// (ex.: Deadlock, que não tem conquistas na Steam). Um appid por chamada
// (o lote com 2+ ids já devolveu 400) e timeout curto, para nunca atrasar
// o hub.
async function resolveAppName(appid: number): Promise<string> {
  try {
    const res = await fetch(`${STORE_API}?appids=${appid}&l=portuguese&cc=BR`, {
      signal: timeoutSignal(10000),
    });
    if (!res.ok) return `App ${appid}`;
    const json = (await res.json()) as Record<
      string,
      { success?: boolean; data?: { name?: string } }
    >;
    const entry = json[String(appid)];
    return entry?.success && entry.data?.name ? entry.data.name : `App ${appid}`;
  } catch {
    return `App ${appid}`;
  }
}

async function handleAchievementsHub(body: Record<string, unknown>, user: AuthUser): Promise<AchievementsHubResponse> {
  const steamId = requireSteamId(body.steamId);
  const apiKey = await requireApiKey(body.apiKey, steamId, user);
  const rawAppids = Array.isArray(body.appids) ? body.appids : [];
  const appids = [...new Set(rawAppids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 20);
  if (appids.length === 0) {
    throw badRequest(
      "invalid_appids",
      "Informa até 20 appids para ler as conquistas (os jogos mais jogados).",
    );
  }

  const games = await mapLimit(appids, 4, async (appid): Promise<HubGame> => {
    // Nome real para jogos sem dados: o schema falha junto, então resolve
    // via appdetails (best-effort). O nome do schema, quando existe, vence.
    const empty = async (error: string, fallbackName?: string): Promise<HubGame> => ({
      appid,
      name: fallbackName ?? (await resolveAppName(appid)),
      unlocked: 0,
      total: 0,
      error,
      achievements: [],
    });
    try {
      const [playerRes, schemaRes, globalRes] = await Promise.all([
        steamGet(
          "/ISteamUserStats/GetPlayerAchievements/v1/",
          { key: apiKey, steamid: steamId, appid: String(appid), l: "portuguese" },
          timeoutSignal(20000),
        ).catch(() => null),
        steamGet(
          "/ISteamUserStats/GetSchemaForGame/v2/",
          { key: apiKey, appid: String(appid), l: "portuguese" },
          timeoutSignal(20000),
        ).catch(() => null),
        // No key needed for the global percentages (Steam docs).
        steamGet(
          "/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/",
          { gameid: String(appid) },
          timeoutSignal(20000),
        ).catch(() => null),
      ]);

      const playerstats = playerRes?.playerstats as
        | {
            success?: boolean;
            error?: string;
            achievements?: { apiname: string; achieved: number; unlocktime: number }[];
          }
        | undefined;
      const schemaGame = schemaRes?.game as
        | {
            gameName?: string;
            availableGameStats?: {
              achievements?: {
                name: string;
                displayName?: string;
                description?: string;
                icon?: string;
                icongray?: string;
              }[];
            };
          }
        | undefined;
      if (!playerstats?.success || !playerstats.achievements) {
        const raw = playerstats?.error ?? "";
        return empty(
          /no stats/i.test(raw)
            ? "Este jogo não tem conquistas na Steam."
            : "Não consegui ler as conquistas deste jogo (perfil privado ou jogo sem estatísticas).",
          schemaGame?.gameName,
        );
      }

      const schemaByName = new Map(
        (schemaGame?.availableGameStats?.achievements ?? []).map((a) => [a.name, a]),
      );
      const globalByName = new Map(
        (
          (globalRes?.achievementpercentages as
            | { achievements?: { name: string; percent: number }[] }
            | undefined)?.achievements ?? []
        ).map((a) => [a.name, a.percent]),
      );

      const achievements: HubAchievement[] = playerstats.achievements.map((a) => {
        const meta = schemaByName.get(a.apiname);
        const pct = globalByName.get(a.apiname);
        return {
          apiname: a.apiname,
          displayName: meta?.displayName ?? a.apiname,
          description: meta?.description ?? null,
          iconUrl: meta?.icon ?? null,
          iconGrayUrl: meta?.icongray ?? null,
          achieved: a.achieved === 1,
          unlockTime: a.unlocktime > 0 ? a.unlocktime : null,
          globalPct: typeof pct === "number" ? pct : null,
        };
      });

      return {
        appid,
        name: schemaGame?.gameName ?? `App ${appid}`,
        unlocked: achievements.filter((a) => a.achieved).length,
        total: achievements.length,
        error: null,
        achievements,
      };
    } catch {
      return empty("A Steam demorou demais para responder sobre este jogo.");
    }
  });

  return {
    games,
    covered: games.filter((g) => !g.error).length,
    requested: appids.length,
  };
}

// ---------------------------------------------------------------------------
// op: achievements-progress — quantas conquistas de quantas, uma chamada por
// jogo, para a lista "Quase prontas" varrer a biblioteca inteira.
// ---------------------------------------------------------------------------

interface AchievementsProgressResponse {
  games: { appid: number; unlocked: number; total: number }[];
  limited: boolean;
}

async function handleAchievementsProgress(body: Record<string, unknown>, user: AuthUser): Promise<AchievementsProgressResponse> {
  const steamId = requireSteamId(body.steamId);
  const apiKey = await requireApiKey(body.apiKey, steamId, user);
  const raw = Array.isArray(body.appids) ? body.appids : [];
  const appids = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (appids.length === 0 || appids.length > 40) {
    throw badRequest("invalid_appids", "Informa de 1 a 40 appids.");
  }
  let limited = false;
  // 40 jogos, 8 por vez, 10 s cada: no pior caso cabe nos 60 s da função.
  const games = await mapLimit(appids, 8, async (appid) => {
    if (limited) return null;
    try {
      const qs = new URLSearchParams({ key: apiKey, steamid: steamId, appid: String(appid) });
      const res = await fetch(`${API}/ISteamUserStats/GetPlayerAchievements/v1/?${qs}`, { signal: timeoutSignal(10000) });
      if (res.status === 429) limited = true;
      // A Steam responde 400 com este texto quando o jogo não tem conquistas.
      // Qualquer outra falha deixa o jogo de fora, para tentar depois.
      if (!res.ok && res.status !== 400) return null;
      const stats = ((await res.json()) as {
        playerstats?: { success?: boolean; error?: string; achievements?: { achieved: number }[] };
      }).playerstats;
      if (stats?.success) {
        const list = stats.achievements ?? [];
        return { appid, unlocked: list.filter((a) => a.achieved === 1).length, total: list.length };
      }
      return /no stats/i.test(stats?.error ?? "") ? { appid, unlocked: 0, total: 0 } : null;
    } catch {
      return null;
    }
  });
  return { games: games.filter((g) => g !== null), limited };
}

// ---------------------------------------------------------------------------
// op: friends — lista de amigos do perfil (aba Comparar)
//
// ISteamUser/GetFriendList/v1 (relationship=friend) devolve só steamid +
// friend_since; nomes, avatares e visibilidade vêm de
// ISteamUser/GetPlayerSummaries/v2, em lotes de até 100 SteamIDs.
// GetOwnedGames NÃO é chamado aqui: a biblioteca de cada amigo é lida
// pelo cliente depois, com o mesmo op "dashboard" por amigo (só entram
// os jogos visíveis para quem chama — ver docs/API-CONTRACT.md).
//
// O 401 do GetFriendList é ambíguo: chave inválida OU lista de amigos
// privada. Para não confundir os dois, um 401/403 aqui dispara uma
// sonda barata (GetPlayerSummaries do próprio usuário, que só precisa
// de uma chave válida): se a sonda também falhar, a chave é o problema;
// se passar, a lista é privada.
// ---------------------------------------------------------------------------

interface FriendListEntry {
  steamid: string;
  relationship?: string;
  friend_since?: number;
}

/** Visibilidade do perfil, conforme `communityvisibilitystate` da Steam. */
type FriendVisibility = "public" | "friends-only" | "private" | "unknown";

function visibilityFromState(state: number | undefined): FriendVisibility {
  switch (state) {
    case 3:
      return "public";
    case 2:
      return "friends-only";
    case 1:
      return "private";
    default:
      return "unknown";
  }
}

interface SteamFriend {
  steamid: string;
  name: string;
  avatar: string | null;
  profileUrl: string | null;
  visibility: FriendVisibility;
  /** Epoch segundos de quando a amizade começou (ou null sem o dado). */
  friendSince: number | null;
}

interface FriendsResponse {
  steamId: string;
  /** Nº de amigos devolvidos em `friends`. */
  total: number;
  /** Na ordem devolvida pela Steam (ordem em que foram adicionados). */
  friends: SteamFriend[];
}

async function fetchFriendList(
  steamId: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<FriendListEntry[]> {
  const qs = new URLSearchParams({
    key: apiKey,
    steamid: steamId,
    relationship: "friend",
  }).toString();
  const res = await fetch(`${API}/ISteamUser/GetFriendList/v1/?${qs}`, { signal });
  if (res.status === 401 || res.status === 403) {
    // Sonda: GetPlayerSummaries do próprio usuário só precisa de uma
    // chave válida. Se ela também falhar, a chave é inválida; se passar,
    // a lista de amigos é privada.
    const probeQs = new URLSearchParams({ key: apiKey, steamids: steamId }).toString();
    const probe = await fetch(`${API}/ISteamUser/GetPlayerSummaries/v2/?${probeQs}`, {
      signal,
    });
    if (probe.status === 401 || probe.status === 403) {
      throw new ApiError(401, "invalid_api_key", "chave inválida");
    }
    throw new ApiError(
      403,
      "friends_list_private",
      "Sua lista de amigos está privada na Steam. Deixa \"Amigos\" público (ou \"somente amigos\") nas configurações de privacidade do perfil para comparar com seus amigos.",
    );
  }
  if (res.status === 429) {
    throw new ApiError(
      429,
      "steam_rate_limited",
      "A Steam limitou as requisições por agora. Tenta de novo em alguns minutos.",
    );
  }
  if (!res.ok) {
    throw new ApiError(
      502,
      "steam_error",
      `A Steam respondeu com erro ${res.status}. Tenta atualizar de novo.`,
    );
  }
  const json = (await res.json()) as {
    friendslist?: { friends?: FriendListEntry[] };
  };
  return json.friendslist?.friends ?? [];
}

async function handleFriends(body: Record<string, unknown>, user: AuthUser): Promise<FriendsResponse> {
  const steamId = requireSteamId(body.steamId);
  const apiKey = await requireApiKey(body.apiKey, steamId, user);
  const signal = timeoutSignal(25000);

  const entries = await fetchFriendList(steamId, apiKey, signal);
  if (entries.length === 0) {
    return { steamId, total: 0, friends: [] };
  }

  // GetPlayerSummaries aceita até 100 SteamIDs por chamada.
  const chunks: string[][] = [];
  for (let i = 0; i < entries.length; i += 100) {
    chunks.push(entries.slice(i, i + 100).map((e) => e.steamid));
  }
  const summariesById = new Map<string, PlayerSummary>();
  await mapLimit(chunks, 4, async (chunk) => {
    const res = await steamGet(
      "/ISteamUser/GetPlayerSummaries/v2/",
      { key: apiKey, steamids: chunk.join(",") },
      signal,
    );
    const players = (res.response as { players?: PlayerSummary[] } | undefined)?.players ?? [];
    for (const p of players) summariesById.set(p.steamid, p);
  });

  // Amigo sem summary (não deveria acontecer) é omitido em vez de
  // inventar nome/avatar — `total` conta só os devolvidos.
  const friends: SteamFriend[] = [];
  for (const entry of entries) {
    const p = summariesById.get(entry.steamid);
    if (!p) continue;
    friends.push({
      steamid: p.steamid,
      name: p.personaname,
      avatar: p.avatarfull ?? null,
      profileUrl: p.profileurl ?? null,
      visibility: visibilityFromState(p.communityvisibilitystate),
      friendSince: typeof entry.friend_since === "number" ? entry.friend_since : null,
    });
  }

  return { steamId, total: friends.length, friends };
}

// ---------------------------------------------------------------------------
// op: resolve
// ---------------------------------------------------------------------------

async function handleResolve(body: Record<string, unknown>, user: AuthUser): Promise<{ steamId: string }> {
  const input = typeof body.input === "string" ? body.input : "";
  if (!input.trim()) {
    throw badRequest("missing_input", "Cola o link do seu perfil Steam.");
  }
  if (input.length > 300) {
    throw badRequest("input_too_long", "Esse link é longo demais.");
  }
  // SteamID64 or /profiles/ links need no key at all.
  const trimmed = input.trim();
  if (/^\d{17}$/.test(trimmed) || /profiles\/(\d{17})/.test(trimmed)) {
    return { steamId: await resolveSteamId(trimmed, "") };
  }
  // Vanity (/id/ name or bare name) needs a key to call ResolveVanityURL.
  // Sem steamId ainda: vale a explícita, a env ou qualquer chave da conta.
  const apiKey = await resolveApiKey(body.apiKey, null, user);
  if (!apiKey) {
    throw new ApiError(
      400,
      "missing_api_key",
      "Para resolver um nome vanity (/id/…) informa a chave da API da Steam (apiKey) ou usa o SteamID64 / link /profiles/… — ou configura STEAM_API_KEY no servidor.",
    );
  }
  return { steamId: await resolveSteamId(trimmed, apiKey) };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).json({});
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: { code: "method_not_allowed", message: "Usa POST com { op, ... }." } });
    return;
  }

  // Portão de login: exige sessão válida e conta aprovada antes de
  // qualquer op (401 sem sessão, 403 conta pendente/rejeitada, 503 sem
  // o banco de contas — o mesmo envelope de erro do resto da API).
  // O usuário da sessão segue para os handlers: a chave guardada é
  // sempre resolvida dentro da conta dele.
  let sessionUser: AuthUser;
  try {
    sessionUser = await requireSession(req);
  } catch (e) {
    if (e instanceof AuthApiError) {
      res.status(e.status).json({ error: { code: e.code, message: e.message } });
      return;
    }
    throw e;
  }

  try {
    const body =
      typeof req.body === "string"
        ? (JSON.parse(req.body) as Record<string, unknown>)
        : ((req.body ?? {}) as Record<string, unknown>);
    const op = typeof body.op === "string" ? body.op : "";
    switch (op) {
      case "dashboard":
        res.status(200).json(await handleDashboard(body, sessionUser));
        return;
      case "achievements":
        res.status(200).json(await handleAchievements(body, sessionUser));
        return;
      case "achievements-hub":
        res.status(200).json(await handleAchievementsHub(body, sessionUser));
        return;
      case "achievements-progress":
        res.status(200).json(await handleAchievementsProgress(body, sessionUser));
        return;
      case "friends":
        res.status(200).json(await handleFriends(body, sessionUser));
        return;
      case "resolve":
        res.status(200).json(await handleResolve(body, sessionUser));
        return;
      default:
        res.status(400).json({
          error: {
            code: "unknown_op",
            message:
              "Op desconhecida. Usa \"dashboard\", \"achievements\", \"achievements-hub\", \"achievements-progress\", \"friends\" ou \"resolve\".",
          },
        });
        return;
    }
  } catch (e) {
    if (e instanceof ApiError) {
      res.status(e.status).json({ error: { code: e.code, message: e.message } });
      return;
    }
    // AbortError (timeout) and anything unexpected: never leak details
    // (and never the key) — generic message, upstream-style status.
    const isTimeout = isTimeoutError(e);
    res.status(isTimeout ? 504 : 500).json({
      error: {
        code: isTimeout ? "upstream_timeout" : "internal_error",
        message: isTimeout
          ? "A Steam demorou demais para responder. Tenta de novo."
          : "Algo deu errado ao falar com a Steam. Tenta de novo.",
      },
    });
  }
}
