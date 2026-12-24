// Monitor Steam (standalone) — Deadlock community API endpoint.
//
// Vercel Serverless Function (Node runtime, TypeScript, zero runtime
// dependencies — only native fetch). GET /api/deadlock?op=... — no API key
// needed, the community Deadlock API (api.deadlock-api.com) is public.
//
// Ops:
//   op=stats&steamId=<SteamID64>            (or &accountId=<32-bit id>)
//   op=hero-meta&heroId=..                  (top builds, items, ability orders)
//   op=build-detail&heroId=..&buildId=..    (one community build: items by phase)
//   op=hero-roster                          (all 44 playable heroes: meta + bans)
//   op=hero-profile&heroId=..              (identity + abilities, sanitized)
//   op=hero-counters&heroId=..             (best/worst matchups, from the 44x43 matrix)
//   op=hero-synergy&heroId=..              (best duos on the same team)
//   op=hero-max-first&heroId=..            (which ability to max first)
//   op=hero-vs-items&heroId=..&enemyId=..  (top items in matches vs one enemy hero)
//   op=sounds&matchId=..&heroId=..&team=Team0|Team1&variant=0
//
// Responses are cached in Redis (server/responseCache.ts), read only AFTER
// the login gate, and only complete ones are stored. They must never carry
// `s-maxage`: the Vercel CDN ignores cookies, so a public cache would serve
// them to anyone without a session.
//
// Sound/image URLs are DIRECT CDN URLs (assets-bucket.deadlock-api.com
// sends `Access-Control-Allow-Origin: *`), never downloaded or proxied.
//
// accountId = SteamID64 - 76561197960265728
//   (ex.: Pabim 76561199009613828 -> 1049348100)

const DEADLOCK_API = "https://api.deadlock-api.com";
const DEADLOCK_SOUNDS_CDN = "https://assets-bucket.deadlock-api.com/assets-api-res/sounds";

// O app inteiro fica atrás do login: sem sessão aprovada, nem o
// glossário responde por URL direta (ver docs/AUTH-ARCHITECTURE.md).
import { AsyncLocalStorage } from "node:async_hooks";
import { AuthApiError, requireSession } from "./authlib.js";
import { cached, type Quality } from "../server/responseCache.js";

// ---------------------------------------------------------------------------
// Minimal Vercel Node-runtime request/response types (no @vercel/node dep).
// ---------------------------------------------------------------------------

interface VercelRequest {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
}

interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function timeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length) as R[];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      if (item === undefined) continue;
      results[i] = await fn(item, i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Upstream failures of the current request, including the ones handlers
 *  swallow (a missing item name…): such a response is never cached. */
const upstream = new AsyncLocalStorage<{ failures: number }>();

async function deadlockGet(path: string): Promise<unknown> {
  try {
    return await deadlockFetch(path);
  } catch (e) {
    // 404 is a stable answer (e.g. a deleted build), not an outage.
    const store = upstream.getStore();
    if (store && !(e instanceof UpstreamNotFound)) store.failures += 1;
    throw e;
  }
}

class UpstreamNotFound extends Error {}

async function deadlockFetch(path: string, retries = 1): Promise<unknown> {
  const res = await fetch(`${DEADLOCK_API}${path}`, {
    headers: { accept: "application/json", "user-agent": "MonitorSteam/1.0" },
    signal: timeoutSignal(30000),
  });
  if (res.status === 429) {
    // Shared ClickHouse budget / 16-way concurrency cap: the API
    // answers 429 with Retry-After: 1. One retry after that delay,
    // then fail like any other upstream error (the client falls back
    // to its localStorage cache for these ops).
    if (retries > 0) {
      const retryAfter = Number(res.headers.get("retry-after") ?? "1");
      const delayMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000;
      await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 5000)));
      return deadlockFetch(path, retries - 1);
    }
    throw new Error("A API comunitária do Deadlock limitou as requisições por agora.");
  }
  if (res.status === 404) {
    throw new UpstreamNotFound("A API comunitária do Deadlock respondeu com erro 404.");
  }
  if (!res.ok) {
    throw new Error(`A API comunitária do Deadlock respondeu com erro ${res.status}.`);
  }
  return res.json();
}

/** SteamID64 -> 32-bit account id the Deadlock API keys players by. */
function steamIdToAccountId(steamId: string): number {
  const accountId = Number(BigInt(steamId) - 76561197960265728n);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    throw new Error("Não consegui derivar a conta do Deadlock desse perfil Steam.");
  }
  return accountId;
}

// ---------------------------------------------------------------------------
// Deadlock stats — same shapes as the original getDeadlockStats response
// (deadlockResponse zod schema in server/src/actions.ts), with direct
// CDN URLs in place of the original owned-blob URLs.
// ---------------------------------------------------------------------------

interface DeadlockHeroStat {
  hero_id: number;
  matches_played: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  last_played?: number;
}

interface DeadlockHero {
  heroId: number;
  name: string;
  matches: number;
  wins: number;
  winRate: number;
  kda: number;
  lastPlayed: number | null;
  iconUrl: string | null;
  cardUrl: string | null;
}

interface DeadlockItem {
  itemId: number;
  name: string;
  /** Shop category: "spirit" | "weapon" | "vitality" (as the API names them). */
  slotType: string | null;
  tier: number | null;
  /** Recorded matches, across the full history, where the item was bought. */
  matches: number;
  iconUrl: string | null;
}

interface DeadlockPatron {
  matches: number;
  wins: number;
}

interface DeadlockRecentForm {
  /** Recorded matches in the window (up to 10, fewer for new players). */
  matches: number;
  wins: number;
  /** Win/loss per match, oldest first, most recent last. */
  results: boolean[];
}

/**
 * One recorded match's full stat line for the player. The best match
 * per hero is the one with most kills, ties broken by KDA then net
 * worth. Shown only in the game monitor detail, never on the share
 * card (the animated match card is generated from a selected match).
 */
interface DeadlockMatch {
  heroId: number;
  matchId: number;
  /** Raw API start_time ("2026-10-20 23:46:10"); date part is shown as-is. */
  startTime: string | null;
  durationS: number | null;
  won: boolean | null;
  /** "Team0" (Hidden King / Âmbar) or "Team1" (Archmother / Safira). */
  team: string | null;
  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  netWorth: number | null;
  lastHits: number | null;
  denies: number | null;
  playerLevel: number | null;
  playerDamage: number | null;
  damageTaken: number | null;
  healing: number | null;
  creepKills: number | null;
  creepDamage: number | null;
  bossDamage: number | null;
  neutralKills: number | null;
  bulletKills: number | null;
  abilityKills: number | null;
  meleeKills: number | null;
  headshotKills: number | null;
}

interface HeroItems {
  heroId: number;
  matches: number;
  items: { itemId: number; matches: number }[];
}

interface DeadlockStatsResponse {
  available: boolean;
  /** True when the totals loaded but the match history did not: items,
   *  patrons, recent form and matches are missing, not zero. */
  partial: boolean;
  error: string | null;
  matches: number;
  wins: number;
  winRate: number;
  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  heroes: DeadlockHero[];
  items: DeadlockItem[];
  itemsMatchesCovered: number;
  /** Every shop item bought per hero (abilities excluded) from the same
   *  recorded-history walk. `matches` is the hero's match count in that
   *  walk — the base for the player's own pick %. */
  heroItems: HeroItems[];
  patrons: { hiddenKing: DeadlockPatron; archmother: DeadlockPatron } | null;
  recentForm: DeadlockRecentForm | null;
  bestMatches: DeadlockMatch[];
  heroMatches: { heroId: number; matches: DeadlockMatch[] }[];
  updatedAt: string | null;
}

const EMPTY_STATS: DeadlockStatsResponse = {
  available: false,
  partial: false,
  error: null,
  matches: 0,
  wins: 0,
  winRate: 0,
  kills: 0,
  deaths: 0,
  assists: 0,
  kda: 0,
  heroes: [],
  items: [],
  itemsMatchesCovered: 0,
  heroItems: [],
  patrons: null,
  recentForm: null,
  bestMatches: [],
  heroMatches: [],
  updatedAt: null,
};

/**
 * Aggregates over the player's recorded matches: top 3 shop items and
 * wins per patron across all time (Team0 = Hidden King / Amber, Team1 =
 * Archmother / Sapphire; the match info carries winning_team and each
 * player their team), plus recent form — wins over the last 10 recorded
 * matches with a known result, which the descending walk meets first —
 * and every recorded match's full stat line grouped by hero (newest
 * first) plus the best match (most kills) per hero, from the same
 * walk's player K/D/A and final stats.
 * The bulk metadata endpoint returns each match's item purchases; it has
 * no offset, so histories longer than one page are walked with a
 * max_match_id cursor (inclusive, hence last id - 1). Abilities are mixed
 * into the purchase list, so only ids in the shop catalog
 * ("type": "upgrade") count. Any failure throws: the caller marks the
 * response as partial instead of passing off a missing history as empty.
 *
 * Normal mode only: this endpoint returns every mode by default, while
 * hero-stats (the totals) defaults to normal — without the filter, Street
 * Brawl leaks into recent form, best matches, items and patrons.
 */
async function fetchMatchHistory(accountId: number): Promise<{
  items: DeadlockItem[];
  matchesCovered: number;
  heroItems: HeroItems[];
  patrons: { hiddenKing: DeadlockPatron; archmother: DeadlockPatron } | null;
  recentForm: DeadlockRecentForm | null;
  bestMatches: DeadlockMatch[];
  heroMatches: { heroId: number; matches: DeadlockMatch[] }[];
}> {
  const empty: {
    items: DeadlockItem[];
    matchesCovered: number;
    heroItems: HeroItems[];
    patrons: { hiddenKing: DeadlockPatron; archmother: DeadlockPatron } | null;
    recentForm: DeadlockRecentForm | null;
    bestMatches: DeadlockMatch[];
    heroMatches: { heroId: number; matches: DeadlockMatch[] }[];
  } = {
    items: [],
    matchesCovered: 0,
    heroItems: [],
    patrons: null,
    recentForm: null,
    bestMatches: [],
    heroMatches: [],
  };
  const catalogPromise = fetchShopCatalog();
  // Awaited after the walk; this only avoids an unhandled rejection if the walk throws first.
  catalogPromise.catch(() => undefined);
  const PAGE_SIZE = 1000;
  type MatchPage = {
    match_id?: number;
    start_time?: string;
    duration_s?: number;
    winning_team?: string;
    players?: {
      account_id?: number;
      hero_id?: number;
      team?: string;
      kills?: number;
      deaths?: number;
      assists?: number;
      net_worth?: number;
      last_hits?: number;
      denies?: number;
      player_level?: number;
      final_stats?: {
        player_damage?: number;
        player_damage_taken?: number;
        player_healing?: number;
        creep_kills?: number;
        creep_damage?: number;
        boss_damage?: number;
        neutral_kills?: number;
        bullet_kills?: number;
        ability_kills?: number;
        melee_kills?: number;
        headshot_kills?: number;
      };
      items?: { item_id?: number }[];
    }[];
  }[];
  // Count, per item, in how many recorded matches it was bought
  // (sold later still counts as bought).
  const counts = new Map<number, { matches: number; firstSeen: number }>();
  // Same count, split per hero, for the player's own pick % per hero.
  const heroItemCounts = new Map<number, Map<number, number>>();
  const heroMatchCounts = new Map<number, number>();
  const patrons = {
    hiddenKing: { matches: 0, wins: 0 },
    archmother: { matches: 0, wins: 0 },
  };
  // Recent form: the walk is newest-first, so the first 10 matches
  // with a known side and winner are the last 10 results.
  const recentResultsDesc: boolean[] = [];
  // Every recorded match grouped by hero (newest first, as walked)
  // and the best match per hero, filled during the same walk. Stored
  // lists are capped so a huge history can't bloat the payload;
  // the best match is computed over the full walk either way.
  const MAX_MATCHES_PER_HERO = 200;
  const MAX_MATCHES_TOTAL = 1500;
  const matchesByHero = new Map<number, DeadlockMatch[]>();
  const bestByHero = new Map<number, DeadlockMatch>();
  let storedMatches = 0;
  const seenMatchIds = new Set<number>();
  let matchesCovered = 0;
  let matchIndex = 0;
  let maxMatchId: number | null = null;
  for (;;) {
    const cursor = maxMatchId === null ? "" : `&max_match_id=${maxMatchId}`;
    const raw = await deadlockGet(
      `/v1/matches/metadata?account_ids=${accountId}&game_mode=normal&only_filtered_players=true&include_player_items=true&include_info=true&include_player_info=true&include_player_kda=true&include_player_final_stats=true&limit=${PAGE_SIZE}&order_by=match_id&order_direction=desc${cursor}`,
    );
    const matches = (Array.isArray(raw) ? raw : []) as MatchPage;
    let oldestMatchId: number | null = null;
    for (const match of matches) {
      if (typeof match.match_id === "number") {
        if (seenMatchIds.has(match.match_id)) continue;
        seenMatchIds.add(match.match_id);
        oldestMatchId =
          oldestMatchId === null
            ? match.match_id
            : Math.min(oldestMatchId, match.match_id);
      }
      const player =
        match.players?.find((p) => p.account_id === accountId) ?? match.players?.[0];
      if (!player) continue;
      matchesCovered += 1;
      // Patron split: only count matches whose side and winner are
      // both known, so the win rates never guess.
      const patron =
        player.team === "Team0"
          ? patrons.hiddenKing
          : player.team === "Team1"
            ? patrons.archmother
            : null;
      if (patron && (match.winning_team === "Team0" || match.winning_team === "Team1")) {
        patron.matches += 1;
        const won = match.winning_team === player.team;
        if (won) patron.wins += 1;
        if (recentResultsDesc.length < 10) recentResultsDesc.push(won);
      }
      // Full stat line for every recorded match: grouped by hero for
      // the match picker, and the best per hero (most kills wins, KDA
      // and net worth break ties) tracked alongside. Only matches
      // with a full K/D/A line count.
      if (
        typeof match.match_id === "number" &&
        typeof player.hero_id === "number" &&
        typeof player.kills === "number" &&
        typeof player.deaths === "number" &&
        typeof player.assists === "number"
      ) {
        const fs = player.final_stats;
        const num = (v: number | undefined): number | null =>
          typeof v === "number" ? v : null;
        const candidate: DeadlockMatch = {
          heroId: player.hero_id,
          matchId: match.match_id,
          startTime: typeof match.start_time === "string" ? match.start_time : null,
          durationS: num(match.duration_s),
          won:
            match.winning_team === "Team0" || match.winning_team === "Team1"
              ? match.winning_team === player.team
              : null,
          team: typeof player.team === "string" ? player.team : null,
          kills: player.kills,
          deaths: player.deaths,
          assists: player.assists,
          kda: (player.kills + player.assists) / Math.max(player.deaths, 1),
          netWorth: num(player.net_worth),
          lastHits: num(player.last_hits),
          denies: num(player.denies),
          playerLevel: num(player.player_level),
          playerDamage: num(fs?.player_damage),
          damageTaken: num(fs?.player_damage_taken),
          healing: num(fs?.player_healing),
          creepKills: num(fs?.creep_kills),
          creepDamage: num(fs?.creep_damage),
          bossDamage: num(fs?.boss_damage),
          neutralKills: num(fs?.neutral_kills),
          bulletKills: num(fs?.bullet_kills),
          abilityKills: num(fs?.ability_kills),
          meleeKills: num(fs?.melee_kills),
          headshotKills: num(fs?.headshot_kills),
        };
        const current = bestByHero.get(player.hero_id);
        const better =
          !current ||
          candidate.kills > current.kills ||
          (candidate.kills === current.kills &&
            (candidate.kda > current.kda ||
              (candidate.kda === current.kda &&
                (candidate.netWorth ?? 0) > (current.netWorth ?? 0))));
        if (better) bestByHero.set(player.hero_id, candidate);
        const heroList = matchesByHero.get(player.hero_id) ?? [];
        if (heroList.length < MAX_MATCHES_PER_HERO && storedMatches < MAX_MATCHES_TOTAL) {
          heroList.push(candidate);
          matchesByHero.set(player.hero_id, heroList);
          storedMatches += 1;
        }
      }
      const bought = new Set(
        (player.items ?? [])
          .map((i) => i.item_id)
          .filter((id): id is number => typeof id === "number" && id > 0),
      );
      for (const itemId of bought) {
        const entry = counts.get(itemId);
        if (entry) entry.matches += 1;
        else counts.set(itemId, { matches: 1, firstSeen: matchIndex });
      }
      if (typeof player.hero_id === "number") {
        let perHero = heroItemCounts.get(player.hero_id);
        if (!perHero) {
          perHero = new Map<number, number>();
          heroItemCounts.set(player.hero_id, perHero);
        }
        heroMatchCounts.set(player.hero_id, (heroMatchCounts.get(player.hero_id) ?? 0) + 1);
        for (const itemId of bought) {
          perHero.set(itemId, (perHero.get(itemId) ?? 0) + 1);
        }
      }
      matchIndex += 1;
    }
    if (matches.length < PAGE_SIZE) break;
    // A full page with no usable cursor would silently truncate the
    // history; fail the items block instead of calling it all time.
    if (oldestMatchId === null || oldestMatchId <= 1) {
      throw new Error("Histórico de partidas do Deadlock sem cursor de paginação.");
    }
    const nextCursor = oldestMatchId - 1;
    if (maxMatchId !== null && nextCursor >= maxMatchId) {
      throw new Error("Paginação do histórico do Deadlock não avançou.");
    }
    maxMatchId = nextCursor;
  }
  if (matchesCovered === 0) {
    return { ...empty };
  }

  const candidates = [...counts.entries()]
    .map(([itemId, c]) => ({ itemId, ...c }))
    .sort((a, b) => b.matches - a.matches || a.firstSeen - b.firstSeen || a.itemId - b.itemId);

  const catalog = await catalogPromise;
  const items: DeadlockItem[] = candidates.flatMap((candidate) => {
    const asset = catalog.get(candidate.itemId);
    return asset ? [{ itemId: candidate.itemId, ...asset, matches: candidate.matches }] : [];
  }).slice(0, 3);
  const patronMatches = patrons.hiddenKing.matches + patrons.archmother.matches;
  const recentResults = [...recentResultsDesc].reverse();
  return {
    items,
    matchesCovered,
    heroItems: [...heroItemCounts.entries()].map(([heroId, perHero]) => ({
      heroId,
      matches: heroMatchCounts.get(heroId) ?? 0,
      items: [...perHero.entries()]
        .filter(([itemId]) => catalog.has(itemId))
        .map(([itemId, matches]) => ({ itemId, matches }))
        .sort((a, b) => b.matches - a.matches),
    })),
    patrons: patronMatches > 0 ? patrons : null,
    recentForm:
      recentResults.length > 0
        ? {
            matches: recentResults.length,
            wins: recentResults.filter(Boolean).length,
            results: recentResults,
          }
        : null,
    // One best match per hero with a recorded K/D/A line; the client
    // looks it up by heroId.
    bestMatches: [...bestByHero.values()],
    heroMatches: [...matchesByHero.entries()].map(([heroId, matches]) => ({
      heroId,
      matches,
    })),
  };
}

/** Shop items by id. One call covers every item, abilities excluded. */
async function fetchShopCatalog(): Promise<
  Map<number, { name: string; slotType: string | null; tier: number | null; iconUrl: string | null }>
> {
  const raw = (await deadlockGet("/v1/assets/items/by-type/upgrade")) as {
    id?: number;
    name?: string;
    item_slot_type?: string;
    item_tier?: number;
    shop_image?: string;
    image?: string;
  }[];
  const catalog = new Map(
    (Array.isArray(raw) ? raw : []).flatMap((i) =>
      typeof i.id === "number" && i.name
        ? [[i.id, {
            name: i.name,
            slotType: i.item_slot_type ?? null,
            tier: i.item_tier ?? null,
            iconUrl: i.shop_image ?? i.image ?? null,
          }] as const]
        : [],
    ),
  );
  if (catalog.size === 0) throw new Error("A API comunitária não devolveu o catálogo de itens.");
  return catalog;
}

async function handleStats(accountId: number): Promise<DeadlockStatsResponse> {
  try {
    const raw = await deadlockGet(`/v1/players/${accountId}/hero-stats?game_mode=normal`);
    const rows = (Array.isArray(raw) ? raw : []).filter(
      (r): r is DeadlockHeroStat =>
        typeof r === "object" &&
        r !== null &&
        typeof (r as DeadlockHeroStat).hero_id === "number" &&
        typeof (r as DeadlockHeroStat).matches_played === "number",
    );
    if (rows.length === 0) {
      throw new Error(
        "A API comunitária do Deadlock ainda não tem partidas registradas pra esse perfil.",
      );
    }
    const sum = (pick: (r: DeadlockHeroStat) => number) =>
      rows.reduce((total, r) => total + (pick(r) || 0), 0);
    const matches = sum((r) => r.matches_played);
    const wins = sum((r) => r.wins);
    const kills = sum((r) => r.kills);
    const deaths = sum((r) => r.deaths);
    const assists = sum((r) => r.assists);

    // Every hero the player has recorded matches with (most played
    // first), so the monitor's hero selector can reach any of them; the
    // cap only guards against pathological histories.
    const played = [...rows]
      .sort((a, b) => b.matches_played - a.matches_played)
      .slice(0, 40);
    const historyPromise = fetchMatchHistory(accountId).catch(() => null);
    const heroes = await mapLimit(played, 6, async (r): Promise<DeadlockHero> => {
      let name = `Herói ${r.hero_id}`;
      let iconUrl: string | null = null;
      let cardUrl: string | null = null;
      try {
        const asset = (await deadlockGet(`/v1/assets/heroes/${r.hero_id}`)) as {
          name?: string;
          images?: Record<string, string | undefined>;
        };
        if (asset.name) name = asset.name;
        // Direct community-API asset URLs (the original owned them in blobs).
        iconUrl = asset.images?.icon_image_small ?? null;
        cardUrl = asset.images?.icon_hero_card ?? null;
      } catch {
        // hero name/art is enrichment; the numbers still stand
      }
      return {
        heroId: r.hero_id,
        name,
        matches: r.matches_played,
        wins: r.wins,
        winRate: r.matches_played > 0 ? r.wins / r.matches_played : 0,
        kda: (r.kills + r.assists) / Math.max(r.deaths, 1),
        lastPlayed: r.last_played ?? null,
        iconUrl,
        cardUrl,
      };
    });

    const history = await historyPromise;
    return {
      available: true,
      partial: history === null,
      error:
        history === null ? "O histórico de partidas não carregou agora — tenta de novo em instantes." : null,
      matches,
      wins,
      winRate: matches > 0 ? wins / matches : 0,
      kills,
      deaths,
      assists,
      kda: (kills + assists) / Math.max(deaths, 1),
      heroes,
      items: history?.items ?? [],
      itemsMatchesCovered: history?.matchesCovered ?? 0,
      heroItems: history?.heroItems ?? [],
      patrons: history?.patrons ?? null,
      recentForm: history?.recentForm ?? null,
      bestMatches: history?.bestMatches ?? [],
      heroMatches: history?.heroMatches ?? [],
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Não consegui buscar os stats do Deadlock agora.";
    return { ...EMPTY_STATS, error: message };
  }
}

// ---------------------------------------------------------------------------
// Per-hero meta: top builds, most-picked items and ability orders
// (community API analytics endpoints, verified live against the API's
// OpenAPI spec on 2026-12-21 — never guessed).
//
//   item-stats?hero_id=X&bucket=hero      -> per-item wins/losses/matches
//   hero-build-stats?hero_ids=X           -> per-build wins/losses/matches
//   ability-order-stats?hero_id=X         -> ability upgrade sequences
//   hero-stats                            -> denominator (hero matches)
//
// All share the same window (the Ranked Beta Season 2 start, so the
// pick % denominator and the item/build windows always line up). Pick
// % = player-matches where the item was bought ÷ total player-matches
// with the hero in the same window. Analytics refresh daily on the
// community API side, so the response is cached for 24h.
// ---------------------------------------------------------------------------

/**
 * Ranked Beta Season 2 start (05/11/2026), verified live against
 * `/v1/assets/ranked-seasons` on 2026-12-22 (season runs to
 * 11/03/2027, timestamp 1804802400). The old value (1795219200 =
 * 21/11/2026) was 16 days into the season, not its start — it was the
 * API's "30 days ago" default frozen on 21/12/2026, and it left the
 * first 16 days of the season out of every meta number. Changing it
 * shifts hero-meta (and the new glossary ops) to the full season.
 * Revisit in March 2027, when Season 2 ends.
 */
const META_SINCE = 1793908800;

interface HeroMetaBuild {
  buildId: number;
  name: string;
  matches: number;
  wins: number;
  winRate: number;
  players: number;
}

interface HeroMetaItem {
  itemId: number;
  name: string;
  /** Shop category: "spirit" | "weapon" | "vitality". */
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
  /** Player-matches where the item was bought. */
  matches: number;
  wins: number;
  winRate: number;
  /** Share of the hero's player-matches where it was bought (0-1). */
  pickRate: number;
  avgBuyTimeS: number | null;
  /** Share of purchases later sold (0-1), or null when unknown. */
  sellRate: number | null;
  avgSellTimeS: number | null;
  /** Average buy time as a share of match duration (0-1), or null. */
  avgBuyTimeRelative: number | null;
}

interface HeroMetaAbilityOrder {
  abilities: { itemId: number; name: string; iconUrl: string | null }[];
  matches: number;
  wins: number;
  winRate: number;
  players: number;
  /** Average game time (s) of each upgrade in the sequence, or []. */
  avgUpgradeTimesS: number[];
  kills: number;
  deaths: number;
  assists: number;
}

interface HeroMetaResponse {
  heroId: number;
  heroName: string;
  available: boolean;
  error: string | null;
  builds: HeroMetaBuild[];
  /** Top 15 items by pick count, most picked first. */
  items: HeroMetaItem[];
  /** Total player-matches with the hero in the window (pick % base). */
  heroMatchesTotal: number;
  abilityOrders: HeroMetaAbilityOrder[];
  /** ISO date the meta window starts at. */
  windowStart: string | null;
  updatedAt: string | null;
}

async function handleHeroMeta(heroId: number): Promise<HeroMetaResponse> {
  const fail = (error: string): HeroMetaResponse => ({
    heroId,
    heroName: `Herói ${heroId}`,
    available: false,
    error,
    builds: [],
    items: [],
    heroMatchesTotal: 0,
    abilityOrders: [],
    windowStart: null,
    updatedAt: null,
  });
  try {
    const [itemStatsRaw, buildStatsRaw, orderStatsRaw, heroStatsRaw, heroAsset] =
      await Promise.all([
        deadlockGet(
          `/v1/analytics/item-stats?hero_id=${heroId}&bucket=hero&min_matches=500&min_unix_timestamp=${META_SINCE}`,
        ),
        deadlockGet(
          `/v1/analytics/hero-build-stats?hero_ids=${heroId}&min_matches=500&min_unix_timestamp=${META_SINCE}`,
        ),
        deadlockGet(
          `/v1/analytics/ability-order-stats?hero_id=${heroId}&min_matches=500&min_unix_timestamp=${META_SINCE}`,
        ),
        deadlockGet(`/v1/analytics/hero-stats?min_unix_timestamp=${META_SINCE}`),
        deadlockGet(`/v1/assets/heroes/${heroId}`).catch(() => null),
      ]);
    const heroName =
      (heroAsset as { name?: string } | null)?.name ?? `Herói ${heroId}`;

    type Row = { matches?: number; wins?: number; losses?: number; players?: number };
    const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const valid = (r: unknown): r is Row =>
      typeof r === "object" && r !== null && num((r as Row).matches) > 0;

    // Denominator: total player-matches with this hero in the window.
    const heroRow = (Array.isArray(heroStatsRaw) ? heroStatsRaw : []).find(
      (r): r is { hero_id: number; matches: number } =>
        typeof r === "object" &&
        r !== null &&
        (r as { hero_id?: number }).hero_id === heroId &&
        typeof (r as { matches?: number }).matches === "number",
    );
    const heroMatchesTotal = heroRow ? heroRow.matches : 0;
    if (heroMatchesTotal <= 0) {
      return fail("A API comunitária ainda não tem dados do meta pra esse herói.");
    }

    // --- Items: top 15 by pick count, assets resolved in batches. ---
    const itemRows = (Array.isArray(itemStatsRaw) ? itemStatsRaw : [])
      .filter(valid)
      .map((r) => ({
        itemId: num((r as { item_id?: number }).item_id),
        wins: num((r as Row).wins),
        losses: num((r as Row).losses),
        matches: num((r as Row).matches),
        avgBuyTimeS: num((r as { avg_buy_time_s?: number }).avg_buy_time_s),
        sold: num((r as { sold?: number }).sold),
        avgSellTimeS: num((r as { avg_sell_time_s?: number }).avg_sell_time_s),
        avgBuyTimeRelative: num(
          (r as { avg_buy_time_relative?: number }).avg_buy_time_relative,
        ),
      }))
      .filter((r) => r.itemId > 0)
      .sort((a, b) => b.matches - a.matches)
      .slice(0, 15);
    const items: HeroMetaItem[] = [];
    for (let start = 0; start < itemRows.length; start += 12) {
      const batch = itemRows.slice(start, start + 12);
      const resolved = await mapLimit(batch, 6, async (row) => {
        try {
          const asset = (await deadlockGet(`/v1/assets/items/${row.itemId}`)) as {
            name?: string;
            type?: string;
            item_slot_type?: string;
            item_tier?: number;
            shop_image?: string;
            image?: string;
          };
          return { row, asset };
        } catch {
          return { row, asset: null };
        }
      });
      for (const { row, asset } of resolved) {
        // Shop upgrades only (item-stats is shop items, but guard
        // against any ability id slipping in).
        if (!asset?.name || asset.type !== "upgrade") continue;
        const total = row.wins + row.losses;
        items.push({
          itemId: row.itemId,
          name: asset.name,
          slotType: asset.item_slot_type ?? null,
          tier: asset.item_tier ?? null,
          iconUrl: asset.shop_image ?? asset.image ?? null,
          matches: row.matches,
          wins: row.wins,
          winRate: total > 0 ? row.wins / total : 0,
          pickRate: row.matches / heroMatchesTotal,
          avgBuyTimeS: row.avgBuyTimeS > 0 ? row.avgBuyTimeS : null,
          sellRate: row.matches > 0 ? row.sold / row.matches : null,
          avgSellTimeS: row.avgSellTimeS > 0 ? row.avgSellTimeS : null,
          avgBuyTimeRelative:
            row.avgBuyTimeRelative > 0 ? row.avgBuyTimeRelative / 100 : null,
        });
      }
    }

    // --- Builds: top 5 by matches, names resolved one by one. ---
    const buildRows = (Array.isArray(buildStatsRaw) ? buildStatsRaw : [])
      .filter(valid)
      .map((r) => ({
        buildId: num((r as { hero_build_id?: number }).hero_build_id),
        wins: num((r as Row).wins),
        losses: num((r as Row).losses),
        matches: num((r as Row).matches),
        players: num((r as Row).players),
      }))
      .filter((r) => r.buildId > 0)
      .sort((a, b) => b.matches - a.matches)
      .slice(0, 5);
    const builds: HeroMetaBuild[] = [];
    for (const row of buildRows) {
      let name = `Build #${row.buildId}`;
      try {
        const build = (await deadlockGet(
          `/v1/builds/${heroId}/${row.buildId}`,
        )) as { hero_build?: { name?: string } };
        if (build.hero_build?.name) name = build.hero_build.name;
      } catch {
        // a deleted/renamed build keeps its id as the name
      }
      const total = row.wins + row.losses;
      builds.push({
        buildId: row.buildId,
        name,
        matches: row.matches,
        wins: row.wins,
        winRate: total > 0 ? row.wins / total : 0,
        players: row.players,
      });
    }

    // --- Ability orders: top 2 by matches, ability names resolved. ---
    const orderRows = (Array.isArray(orderStatsRaw) ? orderStatsRaw : [])
      .filter(valid)
      .map((r) => ({
        abilities: Array.isArray((r as { abilities?: unknown }).abilities)
          ? ((r as { abilities: unknown[] }).abilities.filter(
              (id): id is number => typeof id === "number" && id > 0,
            ) as number[])
          : [],
        avgUpgradeTimesS: Array.isArray(
          (r as { avg_upgrade_times_s?: unknown }).avg_upgrade_times_s,
        )
          ? ((r as { avg_upgrade_times_s: unknown[] }).avg_upgrade_times_s.filter(
              (t): t is number => typeof t === "number" && Number.isFinite(t),
            ) as number[])
          : [],
        wins: num((r as Row).wins),
        losses: num((r as Row).losses),
        matches: num((r as Row).matches),
        players: num((r as Row).players),
        kills: num((r as { total_kills?: number }).total_kills),
        deaths: num((r as { total_deaths?: number }).total_deaths),
        assists: num((r as { total_assists?: number }).total_assists),
      }))
      .filter((r) => r.abilities.length >= 3)
      .sort((a, b) => b.matches - a.matches)
      .slice(0, 2);
    const abilityOrders: HeroMetaAbilityOrder[] = [];
    const abilityIds = [...new Set(orderRows.flatMap((r) => r.abilities))];
    const abilityNames = new Map<number, { name: string; iconUrl: string | null }>();
    for (let start = 0; start < abilityIds.length; start += 12) {
      const batch = abilityIds.slice(start, start + 12);
      const resolved = await mapLimit(batch, 6, async (id) => {
        try {
          const asset = (await deadlockGet(`/v1/assets/items/${id}`)) as {
            name?: string;
            image?: string;
          };
          return { id, asset };
        } catch {
          return { id, asset: null };
        }
      });
      for (const { id, asset } of resolved) {
        if (asset?.name) {
          abilityNames.set(id, { name: asset.name, iconUrl: asset.image ?? null });
        }
      }
    }
    for (const row of orderRows) {
      const abilities = row.abilities
        .map((id) => {
          const resolved = abilityNames.get(id);
          return resolved
            ? { itemId: id, name: resolved.name, iconUrl: resolved.iconUrl }
            : null;
        })
        .filter((a): a is { itemId: number; name: string; iconUrl: string | null } => a !== null);
      if (abilities.length < 3) continue;
      const total = row.wins + row.losses;
      abilityOrders.push({
        abilities,
        matches: row.matches,
        wins: row.wins,
        winRate: total > 0 ? row.wins / total : 0,
        players: row.players,
        avgUpgradeTimesS: row.avgUpgradeTimesS,
        kills: row.kills,
        deaths: row.deaths,
        assists: row.assists,
      });
    }

    return {
      heroId,
      heroName,
      available: true,
      error: null,
      builds,
      items,
      heroMatchesTotal,
      abilityOrders,
      windowStart: new Date(META_SINCE * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar os dados do meta desse herói agora.",
    );
  }
}

// ---------------------------------------------------------------------------
// One community build in detail (`/v1/builds/{hero_id}/{build_id}`).
//
// The build carries its items grouped in author-named categories
// (phases like "Core" or "Survival", plus the game's own
// `#Citadel_HeroBuilds_EarlyGame` etc. keys), each mod an item id.
// Items are resolved through the assets API in batches, like hero-meta.
// Builds change rarely, so the response is cached for 24h.
//
// There is NO write API to favorite a build inside Deadlock — the
// client shows the build id with a copy button and tells the player to
// search it in the hero's in-game build browser, where the favorite
// button lives.
// ---------------------------------------------------------------------------

interface BuildDetailItem {
  itemId: number;
  name: string;
  /** Shop category: "spirit" | "weapon" | "vitality" (as the API names them). */
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
  /** "upgrade" for shop items; anything else is a hero ability. */
  kind: string;
}

interface BuildDetailCategory {
  name: string;
  description: string | null;
  items: BuildDetailItem[];
}

interface BuildDetailResponse {
  heroId: number;
  buildId: number;
  name: string;
  description: string | null;
  available: boolean;
  error: string | null;
  categories: BuildDetailCategory[];
}

/** The game's own phase keys, as authors see them, -> Portuguese. */
function buildCategoryLabel(raw: string): string {
  if (raw === "#Citadel_HeroBuilds_EarlyGame") return "Início de jogo";
  if (raw === "#Citadel_HeroBuilds_MidGame") return "Meio de jogo";
  if (raw === "#Citadel_HeroBuilds_LateGame") return "Fim de jogo";
  return raw;
}

async function handleBuildDetail(
  heroId: number,
  buildId: number,
): Promise<BuildDetailResponse> {
  const fail = (error: string): BuildDetailResponse => ({
    heroId,
    buildId,
    name: `Build #${buildId}`,
    description: null,
    available: false,
    error,
    categories: [],
  });
  try {
    const raw = (await deadlockGet(`/v1/builds/${heroId}/${buildId}`)) as {
      hero_build?: {
        name?: string;
        description?: string;
        details?: {
          mod_categories?: {
            name?: string;
            description?: string;
            mods?: { ability_id?: number }[];
          }[];
        };
      };
    };
    const build = raw.hero_build;
    if (!build) {
      return fail("Não encontrei essa build na API comunitária (ela pode ter sido apagada).");
    }
    const categoriesRaw = (build.details?.mod_categories ?? [])
      .map((c) => ({
        name: buildCategoryLabel(c.name ?? "Itens"),
        description: c.description ?? null,
        ids: (c.mods ?? [])
          .map((m) => (typeof m.ability_id === "number" ? m.ability_id : 0))
          .filter((id) => id > 0),
      }))
      .filter((c) => c.ids.length > 0);
    if (categoriesRaw.length === 0) {
      return fail("Essa build não tem itens listados na API comunitária.");
    }

    const allIds = [...new Set(categoriesRaw.flatMap((c) => c.ids))];
    const resolved = new Map<number, BuildDetailItem>();
    for (let start = 0; start < allIds.length; start += 12) {
      const batch = allIds.slice(start, start + 12);
      const results = await mapLimit(batch, 6, async (id) => {
        try {
          const asset = (await deadlockGet(`/v1/assets/items/${id}`)) as {
            name?: string;
            type?: string;
            item_slot_type?: string;
            item_tier?: number;
            shop_image?: string;
            image?: string;
          };
          return { id, asset };
        } catch {
          return { id, asset: null };
        }
      });
      for (const { id, asset } of results) {
        if (!asset?.name) continue;
        resolved.set(id, {
          itemId: id,
          name: asset.name,
          slotType: asset.item_slot_type ?? null,
          tier: asset.item_tier ?? null,
          iconUrl: asset.shop_image ?? asset.image ?? null,
          kind: asset.type ?? "upgrade",
        });
      }
    }

    const categories: BuildDetailCategory[] = categoriesRaw
      .map((c) => ({
        name: c.name,
        description: c.description,
        items: c.ids
          .map((id) => resolved.get(id) ?? null)
          .filter((i): i is BuildDetailItem => i !== null),
      }))
      .filter((c) => c.items.length > 0);
    if (categories.length === 0) {
      return fail("Não consegui resolver os itens dessa build agora.");
    }

    return {
      heroId,
      buildId,
      name: build.name ?? `Build #${buildId}`,
      description: build.description ?? null,
      available: true,
      error: null,
      categories,
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar os detalhes dessa build agora.",
    );
  }
}

// ---------------------------------------------------------------------------
// Deadlock hero glossary (new tab "Deadlock").
//
// All six ops share the Season 2 window (META_SINCE) so win/pick/KDA,
// counters and synergy are comparable with hero-meta. Analytics refresh
// daily upstream, so every response is cached for 24h; the
// client also caches per hero in localStorage, like hero-meta.
//
//   hero-roster    hero-stats + hero-ban-stats + assets/heroes (1 call
//                  each, all 44 playable heroes at once)
//   hero-profile   assets/heroes/{id} + assets/items/by-hero-id/{id}
//   hero-counters  hero-counter-stats matrix (44x43, 1 call, filtered
//                  server-side — the endpoint ignores hero_id)
//   hero-synergy   hero-synergy-stats matrix (946 pairs, 1 call,
//                  filtered server-side — same, no hero filter)
//   hero-max-first ability-max-first-stats?hero_id=X (433 bytes)
//   hero-vs-items  item-stats?hero_id=X&enemy_hero_ids=Y (top 8)
//
// Enemy-hero names/icons are NOT resolved here for counters/synergy:
// the client already has the roster, so it joins on heroId locally
// (one less 1.25 MB assets fetch per hero).
//
// Ability descriptions come with inline HTML/SVG from the API — they
// are sanitized to plain text server-side, never rendered as HTML.
// ---------------------------------------------------------------------------

/**
 * Strip the API's inline HTML from ability/lore text: remove <svg>
 * icons entirely, turn <br> into line breaks, drop every other tag
 * and decode the common entities. Returns plain text.
 */
function stripHtml(value: string): string {
  return value
    .replace(/<svg[\s\S]*?<\/svg>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const numField = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

interface HeroRosterHero {
  heroId: number;
  name: string;
  complexity: number | null;
  heroType: string | null;
  tags: string[];
  gunTag: string | null;
  iconUrl: string | null;
  cardUrl: string | null;
  colorHex: string | null;
  matches: number;
  wins: number;
  winRate: number;
  /** Share of matches the hero is picked in (0-1). */
  pickRate: number;
  kda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  /** Shots hit / (hit + missed), 0-1. */
  accuracy: number;
  /** Share of ranked matches with ban data where the hero is banned. */
  banRate: number | null;
  banMatches: number;
}

interface HeroRosterResponse {
  available: boolean;
  error: string | null;
  heroes: HeroRosterHero[];
  /** Total matches (all heroes) in the window — pick % base. */
  totalMatches: number;
  windowStart: string | null;
  updatedAt: string | null;
}

async function handleHeroRoster(): Promise<HeroRosterResponse> {
  const fail = (error: string): HeroRosterResponse => ({
    available: false,
    error,
    heroes: [],
    totalMatches: 0,
    windowStart: null,
    updatedAt: null,
  });
  try {
    const [heroStatsRaw, banStatsRaw, heroesRaw] = await Promise.all([
      deadlockGet(`/v1/analytics/hero-stats?min_unix_timestamp=${META_SINCE}`),
      deadlockGet(`/v1/analytics/hero-ban-stats?min_unix_timestamp=${META_SINCE}`),
      deadlockGet(`/v1/assets/heroes`),
    ]);
    const statById = new Map<number, Record<string, number>>();
    for (const r of Array.isArray(heroStatsRaw) ? heroStatsRaw : []) {
      if (typeof r !== "object" || r === null) continue;
      const id = numField((r as { hero_id?: number }).hero_id);
      if (id <= 0) continue;
      const row: Record<string, number> = {};
      for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
        if (typeof v === "number") row[k] = v;
      }
      statById.set(id, row);
    }
    const banById = new Map<number, { bans: number; matches: number }>();
    for (const r of Array.isArray(banStatsRaw) ? banStatsRaw : []) {
      if (typeof r !== "object" || r === null) continue;
      const id = numField((r as { hero_id?: number }).hero_id);
      if (id <= 0) continue;
      banById.set(id, {
        bans: numField((r as { bans?: number }).bans),
        matches: numField((r as { matches?: number }).matches),
      });
    }
    const assets = (Array.isArray(heroesRaw) ? heroesRaw : []).filter(
      (h): h is Record<string, unknown> =>
        typeof h === "object" &&
        h !== null &&
        (h as { player_selectable?: boolean }).player_selectable === true &&
        typeof (h as { id?: number }).id === "number",
    );
    if (assets.length === 0) {
      return fail("A API comunitária não devolveu a lista de heróis agora.");
    }
    const heroes: HeroRosterHero[] = [];
    let totalMatches = 0;
    for (const h of assets) {
      const id = h.id as number;
      const stat = statById.get(id);
      const matches = stat ? numField(stat.matches) : 0;
      totalMatches += matches;
      const wins = stat ? numField(stat.wins) : 0;
      const kills = stat ? numField(stat.total_kills) : 0;
      const deaths = stat ? numField(stat.total_deaths) : 0;
      const assists = stat ? numField(stat.total_assists) : 0;
      const shotsHit = stat ? numField(stat.total_shots_hit) : 0;
      const shotsMissed = stat ? numField(stat.total_shots_missed) : 0;
      const bucketMatches = stat ? numField(stat.bucket_matches_since_first_day) : 0;
      const ban = banById.get(id);
      const images = (h.images ?? {}) as Record<string, string | undefined>;
      const colors = (h.colors ?? {}) as Record<string, string | undefined>;
      heroes.push({
        heroId: id,
        name: typeof h.name === "string" ? h.name : `Herói ${id}`,
        complexity:
          typeof h.complexity === "number" ? h.complexity : null,
        heroType: typeof h.hero_type === "string" ? h.hero_type : null,
        tags: Array.isArray(h.tags)
          ? (h.tags.filter((t): t is string => typeof t === "string") as string[])
          : [],
        gunTag: typeof h.gun_tag === "string" ? h.gun_tag : null,
        iconUrl: images.icon_image_small ?? images.icon_hero_card ?? null,
        cardUrl: images.icon_hero_card ?? null,
        colorHex: colors.style_hex ?? null,
        matches,
        wins,
        winRate: matches > 0 ? wins / matches : 0,
        // 12 players per match; bucket_matches_since_first_day
        // corrects heroes added mid-window (see API audit §2.1).
        pickRate: bucketMatches > 0 ? (matches / bucketMatches) * 12 : 0,
        kda: (kills + assists) / Math.max(deaths, 1),
        avgKills: matches > 0 ? kills / matches : 0,
        avgDeaths: matches > 0 ? deaths / matches : 0,
        avgAssists: matches > 0 ? assists / matches : 0,
        accuracy:
          shotsHit + shotsMissed > 0 ? shotsHit / (shotsHit + shotsMissed) : 0,
        banRate:
          ban && ban.matches > 0 ? ban.bans / ban.matches : null,
        banMatches: ban ? ban.matches : 0,
      });
    }
    heroes.sort((a, b) => b.winRate - a.winRate || b.matches - a.matches);
    return {
      available: true,
      error: null,
      heroes,
      totalMatches,
      windowStart: new Date(META_SINCE * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar a lista de heróis agora.",
    );
  }
}

interface HeroProfileAbility {
  abilityId: number;
  name: string;
  iconUrl: string | null;
  /** Trained from the start of the match. */
  startTrained: boolean;
  /** Plain text (HTML/SVG stripped server-side). */
  description: string;
  tier2: string | null;
  tier3: string | null;
  properties: { label: string; value: string }[];
}

interface HeroProfileResponse {
  heroId: number;
  heroName: string;
  available: boolean;
  error: string | null;
  complexity: number | null;
  heroType: string | null;
  tags: string[];
  gunTag: string | null;
  gender: string | null;
  colorHex: string | null;
  lore: string | null;
  iconUrl: string | null;
  cardUrl: string | null;
  startingStats: { label: string; value: number }[];
  levelUp: { label: string; value: number }[];
  abilities: HeroProfileAbility[];
  updatedAt: string | null;
}

const PROFILE_START_STATS: { key: string; label: string }[] = [
  { key: "max_health", label: "Vida" },
  { key: "max_move_speed", label: "Velocidade" },
  { key: "sprint_speed", label: "Sprint" },
  { key: "stamina", label: "Stamina" },
  { key: "light_melee_damage", label: "Dano corpo a corpo leve" },
  { key: "heavy_melee_damage", label: "Dano corpo a corpo pesado" },
  { key: "base_health_regen", label: "Regen de vida" },
];

const PROFILE_LEVEL_UP: { key: string; label: string }[] = [
  { key: "MODIFIER_VALUE_BASE_HEALTH_FROM_LEVEL", label: "Vida por nível" },
  { key: "MODIFIER_VALUE_BASE_BULLET_DAMAGE_FROM_LEVEL", label: "Dano de bala por nível" },
  { key: "MODIFIER_VALUE_BASE_MELEE_DAMAGE_FROM_LEVEL", label: "Dano corpo a corpo por nível" },
  { key: "MODIFIER_VALUE_TECH_POWER", label: "Poder de espírito por nível" },
];

const PROFILE_ABILITY_PROPS: { key: string; label: string }[] = [
  { key: "AbilityCooldown", label: "Cooldown" },
  { key: "AbilityDuration", label: "Duração" },
  { key: "AbilityCastRange", label: "Alcance" },
  { key: "AbilityCharges", label: "Cargas" },
];

async function handleHeroProfile(heroId: number): Promise<HeroProfileResponse> {
  const fail = (error: string): HeroProfileResponse => ({
    heroId,
    heroName: `Herói ${heroId}`,
    available: false,
    error,
    complexity: null,
    heroType: null,
    tags: [],
    gunTag: null,
    gender: null,
    colorHex: null,
    lore: null,
    iconUrl: null,
    cardUrl: null,
    startingStats: [],
    levelUp: [],
    abilities: [],
    updatedAt: null,
  });
  try {
    const [heroRaw, abilitiesRaw] = await Promise.all([
      deadlockGet(`/v1/assets/heroes/${heroId}`),
      deadlockGet(`/v1/assets/items/by-hero-id/${heroId}`),
    ]);
    if (typeof heroRaw !== "object" || heroRaw === null) {
      return fail("Não encontrei esse herói na API comunitária.");
    }
    const hero = heroRaw as Record<string, unknown>;
    const heroName =
      typeof hero.name === "string" ? hero.name : `Herói ${heroId}`;
    const images = (hero.images ?? {}) as Record<string, string | undefined>;
    const colors = (hero.colors ?? {}) as Record<string, string | undefined>;
    const description = (hero.description ?? {}) as Record<string, unknown>;
    const lore =
      typeof description.lore === "string" && description.lore.trim()
        ? stripHtml(description.lore)
        : null;

    const startingStatsRaw = (hero.starting_stats ?? {}) as Record<
      string,
      { value?: number } | number
    >;
    const startingStats: { label: string; value: number }[] = [];
    for (const { key, label } of PROFILE_START_STATS) {
      const entry = startingStatsRaw[key];
      const value =
        typeof entry === "number" ? entry : numField((entry as { value?: number } | undefined)?.value);
      if (value !== 0) startingStats.push({ label, value });
    }
    const levelUpRaw = (hero.standard_level_up_upgrades ?? {}) as Record<string, unknown>;
    const levelUp: { label: string; value: number }[] = [];
    for (const { key, label } of PROFILE_LEVEL_UP) {
      const value = numField(levelUpRaw[key]);
      if (value !== 0) levelUp.push({ label, value });
    }

    // Signature order (1-4) from the hero asset, so the abilities
    // come back in the game's own order, not the asset list's.
    const heroItems = (hero.items ?? {}) as Record<string, string | undefined>;
    const signatureOrder = ["signature1", "signature2", "signature3", "signature4"]
      .map((k) => heroItems[k])
      .filter((c): c is string => typeof c === "string");
    const orderIndex = new Map(signatureOrder.map((c, i) => [c, i]));
    const classNameById = new Map<number, string>();
    for (const a of Array.isArray(abilitiesRaw) ? abilitiesRaw : []) {
      if (typeof a !== "object" || a === null) continue;
      const item = a as Record<string, unknown>;
      const id = numField(item.id);
      if (id > 0 && typeof item.class_name === "string") {
        classNameById.set(id, item.class_name);
      }
    }

    const abilities: HeroProfileAbility[] = [];
    for (const a of Array.isArray(abilitiesRaw) ? abilitiesRaw : []) {
      if (typeof a !== "object" || a === null) continue;
      const item = a as Record<string, unknown>;
      if (item.type !== "ability") continue;
      const desc = (item.description ?? {}) as Record<string, unknown>;
      const text =
        typeof desc.desc === "string" ? stripHtml(desc.desc) : "";
      // The melee entry has no description — it is not a signature
      // ability, so it drops out here naturally.
      if (!text) continue;
      const t2 =
        typeof desc.t2_desc === "string" && desc.t2_desc.trim()
          ? stripHtml(desc.t2_desc)
          : null;
      const t3 =
        typeof desc.t3_desc === "string" && desc.t3_desc.trim()
          ? stripHtml(desc.t3_desc)
          : null;
      const propsRaw = (item.properties ?? {}) as Record<
        string,
        { value?: string | number; postfix?: string } | unknown
      >;
      const properties: { label: string; value: string }[] = [];
      for (const { key, label } of PROFILE_ABILITY_PROPS) {
        const prop = propsRaw[key] as
          | { value?: string | number; postfix?: string }
          | undefined;
        if (prop && prop.value !== undefined && prop.value !== "") {
          const numeric = Number(String(prop.value).replace(/[^0-9.\-]/g, ""));
          // 0 means "doesn't apply" for these properties (no duration,
          // no range, no cooldown) — showing "0s"/"0m" is noise.
          if (Number.isFinite(numeric) && numeric === 0) continue;
          // 1 charge is the default for every ability — only show
          // charges when the ability actually has more than one.
          if (key === "AbilityCharges" && Number.isFinite(numeric) && numeric <= 1) continue;
          const text = String(prop.value);
          const postfix = prop.postfix ?? "";
          // Some values already carry their unit ("50m") while the
          // API also sends the postfix ("m") — don't double it.
          properties.push({
            label,
            value: postfix && !text.endsWith(postfix) ? `${text}${postfix}` : text,
          });
        }
      }
      abilities.push({
        abilityId: numField(item.id),
        name: typeof item.name === "string" ? item.name : `Habilidade ${numField(item.id)}`,
        iconUrl:
          typeof item.image_webp === "string"
            ? item.image_webp
            : typeof item.image === "string"
              ? item.image
              : null,
        startTrained: item.start_trained === true,
        description: text,
        tier2: t2,
        tier3: t3,
        properties,
      });
    }
    abilities.sort(
      (a, b) =>
        (orderIndex.get(classNameById.get(a.abilityId) ?? "") ?? 99) -
        (orderIndex.get(classNameById.get(b.abilityId) ?? "") ?? 99),
    );

    return {
      heroId,
      heroName,
      available: true,
      error: null,
      complexity: typeof hero.complexity === "number" ? hero.complexity : null,
      heroType: typeof hero.hero_type === "string" ? hero.hero_type : null,
      tags: Array.isArray(hero.tags)
        ? (hero.tags.filter((t): t is string => typeof t === "string") as string[])
        : [],
      gunTag: typeof hero.gun_tag === "string" ? hero.gun_tag : null,
      gender: typeof hero.gender === "string" ? hero.gender : null,
      colorHex: colors.style_hex ?? null,
      lore,
      iconUrl: images.icon_image_small ?? images.icon_hero_card ?? null,
      cardUrl: images.icon_hero_card ?? null,
      startingStats,
      levelUp,
      abilities,
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar o perfil desse herói agora.",
    );
  }
}

interface HeroCounterRow {
  enemyHeroId: number;
  winRate: number;
  matches: number;
  kda: number;
  enemyKda: number;
  /** Average net-worth (souls) difference per match, hero minus enemy. */
  soulDiffPerMatch: number;
}

interface HeroCountersResponse {
  heroId: number;
  available: boolean;
  error: string | null;
  /** 5 lowest win rates (hardest matchups), worst first. */
  worst: HeroCounterRow[];
  /** 5 highest win rates (easiest matchups), best first. */
  best: HeroCounterRow[];
  windowStart: string | null;
  updatedAt: string | null;
}

async function handleHeroCounters(heroId: number): Promise<HeroCountersResponse> {
  const fail = (error: string): HeroCountersResponse => ({
    heroId,
    available: false,
    error,
    worst: [],
    best: [],
    windowStart: null,
    updatedAt: null,
  });
  try {
    const raw = await deadlockGet(
      `/v1/analytics/hero-counter-stats?same_lane_filter=true&min_unix_timestamp=${META_SINCE}&min_matches=100`,
    );
    const rows: HeroCounterRow[] = [];
    for (const r of Array.isArray(raw) ? raw : []) {
      if (typeof r !== "object" || r === null) continue;
      const row = r as Record<string, unknown>;
      if (numField(row.hero_id) !== heroId) continue;
      const matches = numField(row.matches_played);
      // The matrix is huge and noisy at the tail; only matchups with
      // real sample size make the lists.
      if (matches < 1000) continue;
      const kills = numField(row.kills);
      const deaths = numField(row.deaths);
      const assists = numField(row.assists);
      const enemyKills = numField(row.enemy_kills);
      const enemyDeaths = numField(row.enemy_deaths);
      const enemyAssists = numField(row.enemy_assists);
      rows.push({
        enemyHeroId: numField(row.enemy_hero_id),
        winRate: matches > 0 ? numField(row.wins) / matches : 0,
        matches,
        kda: (kills + assists) / Math.max(deaths, 1),
        enemyKda: (enemyKills + enemyAssists) / Math.max(enemyDeaths, 1),
        soulDiffPerMatch:
          matches > 0
            ? (numField(row.networth) - numField(row.enemy_networth)) / matches
            : 0,
      });
    }
    if (rows.length === 0) {
      return fail("A API comunitária ainda não tem dados de confrontos pra esse herói.");
    }
    const byWinRate = [...rows].sort((a, b) => a.winRate - b.winRate);
    return {
      heroId,
      available: true,
      error: null,
      worst: byWinRate.slice(0, 5),
      best: byWinRate.slice(-5).reverse(),
      windowStart: new Date(META_SINCE * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar os confrontos desse herói agora.",
    );
  }
}

interface HeroSynergyRow {
  otherHeroId: number;
  winRate: number;
  matches: number;
}

interface HeroSynergyResponse {
  heroId: number;
  available: boolean;
  error: string | null;
  /** Top 5 duos by win rate, best first. */
  topDuos: HeroSynergyRow[];
  windowStart: string | null;
  updatedAt: string | null;
}

async function handleHeroSynergy(heroId: number): Promise<HeroSynergyResponse> {
  const fail = (error: string): HeroSynergyResponse => ({
    heroId,
    available: false,
    error,
    topDuos: [],
    windowStart: null,
    updatedAt: null,
  });
  try {
    const raw = await deadlockGet(
      `/v1/analytics/hero-synergy-stats?same_lane_filter=true&min_unix_timestamp=${META_SINCE}&min_matches=100`,
    );
    const rows: HeroSynergyRow[] = [];
    for (const r of Array.isArray(raw) ? raw : []) {
      if (typeof r !== "object" || r === null) continue;
      const row = r as Record<string, unknown>;
      const id1 = numField(row.hero_id1);
      const id2 = numField(row.hero_id2);
      if (id1 !== heroId && id2 !== heroId) continue;
      const other = id1 === heroId ? id2 : id1;
      const matches = numField(row.matches_played);
      if (matches < 1000) continue;
      rows.push({
        otherHeroId: other,
        winRate: matches > 0 ? numField(row.wins) / matches : 0,
        matches,
      });
    }
    if (rows.length === 0) {
      return fail("A API comunitária ainda não tem dados de duplas pra esse herói.");
    }
    rows.sort((a, b) => b.winRate - a.winRate || b.matches - a.matches);
    return {
      heroId,
      available: true,
      error: null,
      topDuos: rows.slice(0, 5),
      windowStart: new Date(META_SINCE * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar as duplas desse herói agora.",
    );
  }
}

interface HeroMaxFirstRow {
  abilityId: number;
  name: string;
  iconUrl: string | null;
  matches: number;
  winRate: number;
  players: number;
}

interface HeroMaxFirstResponse {
  heroId: number;
  available: boolean;
  error: string | null;
  /** Abilities by how often players max them first, most common first. */
  first: HeroMaxFirstRow[];
  /** Players who maxed no ability first (share of the sample). */
  unmaxed: { matches: number; winRate: number } | null;
  windowStart: string | null;
  updatedAt: string | null;
}

async function handleHeroMaxFirst(heroId: number): Promise<HeroMaxFirstResponse> {
  const fail = (error: string): HeroMaxFirstResponse => ({
    heroId,
    available: false,
    error,
    first: [],
    unmaxed: null,
    windowStart: null,
    updatedAt: null,
  });
  try {
    const [raw, abilitiesRaw] = await Promise.all([
      deadlockGet(
        `/v1/analytics/ability-max-first-stats?hero_id=${heroId}&min_unix_timestamp=${META_SINCE}&min_matches=500`,
      ),
      deadlockGet(`/v1/assets/items/by-hero-id/${heroId}`).catch(() => null),
    ]);
    const names = new Map<number, { name: string; iconUrl: string | null }>();
    for (const a of Array.isArray(abilitiesRaw) ? abilitiesRaw : []) {
      if (typeof a !== "object" || a === null) continue;
      const item = a as Record<string, unknown>;
      const id = numField(item.id);
      if (id > 0 && typeof item.name === "string") {
        names.set(id, {
          name: item.name,
          iconUrl:
            typeof item.image_webp === "string"
              ? item.image_webp
              : typeof item.image === "string"
                ? item.image
                : null,
        });
      }
    }
    const first: HeroMaxFirstRow[] = [];
    let unmaxed: { matches: number; winRate: number } | null = null;
    for (const r of Array.isArray(raw) ? raw : []) {
      if (typeof r !== "object" || r === null) continue;
      const row = r as Record<string, unknown>;
      const matches = numField(row.matches);
      const wins = numField(row.wins);
      const losses = numField(row.losses);
      const total = wins + losses;
      const winRate = total > 0 ? wins / total : 0;
      const abilityId = row.ability_id;
      if (abilityId === null || abilityId === undefined) {
        unmaxed = { matches, winRate };
        continue;
      }
      const id = numField(abilityId);
      if (id <= 0) continue;
      const resolved = names.get(id);
      first.push({
        abilityId: id,
        name: resolved?.name ?? `Habilidade ${id}`,
        iconUrl: resolved?.iconUrl ?? null,
        matches,
        winRate,
        players: numField(row.players),
      });
    }
    if (first.length === 0) {
      return fail("A API comunitária ainda não tem dados de maxar primeiro pra esse herói.");
    }
    first.sort((a, b) => b.matches - a.matches);
    return {
      heroId,
      available: true,
      error: null,
      first,
      unmaxed,
      windowStart: new Date(META_SINCE * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar qual habilidade maxar primeiro agora.",
    );
  }
}

interface HeroVsItem {
  itemId: number;
  name: string;
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
  /** Matches with the hero against this enemy where it was bought. */
  matches: number;
  wins: number;
  winRate: number;
  avgBuyTimeS: number | null;
}

interface HeroVsItemsResponse {
  heroId: number;
  enemyHeroId: number;
  available: boolean;
  error: string | null;
  /** Top 8 items by matches bought, most bought first. */
  items: HeroVsItem[];
  windowStart: string | null;
  updatedAt: string | null;
}

async function handleHeroVsItems(
  heroId: number,
  enemyHeroId: number,
): Promise<HeroVsItemsResponse> {
  const fail = (error: string): HeroVsItemsResponse => ({
    heroId,
    enemyHeroId,
    available: false,
    error,
    items: [],
    windowStart: null,
    updatedAt: null,
  });
  try {
    const raw = await deadlockGet(
      `/v1/analytics/item-stats?hero_id=${heroId}&enemy_hero_ids=${enemyHeroId}&bucket=hero&min_matches=500&min_unix_timestamp=${META_SINCE}`,
    );
    const rows = (Array.isArray(raw) ? raw : [])
      .filter(
        (r): r is Record<string, unknown> =>
          typeof r === "object" && r !== null && numField((r as { matches?: number }).matches) > 0,
      )
      .map((r) => ({
        itemId: numField((r as { item_id?: number }).item_id),
        wins: numField((r as { wins?: number }).wins),
        losses: numField((r as { losses?: number }).losses),
        matches: numField((r as { matches?: number }).matches),
        avgBuyTimeS: numField((r as { avg_buy_time_s?: number }).avg_buy_time_s),
      }))
      .filter((r) => r.itemId > 0)
      .sort((a, b) => b.matches - a.matches)
      .slice(0, 8);
    if (rows.length === 0) {
      return fail("A API comunitária ainda não tem dados de itens contra esse herói.");
    }
    const items: HeroVsItem[] = [];
    for (let start = 0; start < rows.length; start += 12) {
      const batch = rows.slice(start, start + 12);
      const resolved = await mapLimit(batch, 6, async (row) => {
        try {
          const asset = (await deadlockGet(`/v1/assets/items/${row.itemId}`)) as {
            name?: string;
            type?: string;
            item_slot_type?: string;
            item_tier?: number;
            shop_image?: string;
            image?: string;
          };
          return { row, asset };
        } catch {
          return { row, asset: null };
        }
      });
      for (const { row, asset } of resolved) {
        if (!asset?.name || asset.type !== "upgrade") continue;
        const total = row.wins + row.losses;
        items.push({
          itemId: row.itemId,
          name: asset.name,
          slotType: asset.item_slot_type ?? null,
          tier: asset.item_tier ?? null,
          iconUrl: asset.shop_image ?? asset.image ?? null,
          matches: row.matches,
          wins: row.wins,
          winRate: total > 0 ? row.wins / total : 0,
          avgBuyTimeS: row.avgBuyTimeS > 0 ? row.avgBuyTimeS : null,
        });
      }
    }
    return {
      heroId,
      enemyHeroId,
      available: true,
      error: null,
      items,
      windowStart: new Date(META_SINCE * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (e) {
    return fail(
      e instanceof Error
        ? e.message
        : "Não consegui buscar os itens contra esse herói agora.",
    );
  }
}

// ---------------------------------------------------------------------------
// Deadlock voice lines for the animated match card (community API sounds)
//
// The sounds index (`/v1/assets/sounds`, ~18MB / 134k files) maps every
// game sound to the assets CDN; the voice-line URLs follow a fixed
// pattern verified against that index for every playable hero:
// `vo/<codename>/<codename>_select_NN.mp3` for the hero's selection
// line (the hero's signature line, 10 variants) and
// `vo/announcer/<male|female>_patron/patron_<male|female>_praise_<codename>.mp3`
// for the patron praising the hero by name. The codename comes from
// the hero asset's `class_name` (`hero_doorman` -> `doorman`). Only
// the files a card needs are checked, never the full index. Exceptions
// handled by candidate order: Sinclair's lines live under
// `magician_henry_select_NN`, and a few heroes have `_alt` variants
// instead of the plain file.
//
// The game's title theme (`music/music_title_155bpm.mp3`, 170s) rides
// along as the card's background bed, ducked under the voice lines
// client-side. Playback order (client): patron line first, then the
// hero's selection line, theme underneath the whole card.
// ---------------------------------------------------------------------------

interface MatchCardSoundsResponse {
  heroName: string;
  /** Hero selection line ("fala principal"), direct CDN URL. */
  heroLineUrl: string | null;
  /** Which selection variant (1-10) was picked for this card. */
  heroLineVariant: number | null;
  /** "Hidden King" (Team0/Âmbar) or "Archmother" (Team1/Safira). */
  patronName: string;
  /** Patron praising the hero by name, direct CDN URL. */
  patronLineUrl: string | null;
  /** Deadlock title theme, played in the background, direct CDN URL. */
  themeUrl: string | null;
  error: string | null;
  /** Aliases (same values as heroLineUrl / patronLineUrl) for the
   *  standalone contract shorthand `{ patronUrl, heroUrl, themeUrl }`. */
  patronUrl: string | null;
  heroUrl: string | null;
}

const THEME_URL = `${DEADLOCK_SOUNDS_CDN}/music/music_title_155bpm.mp3`;

/**
 * Does this audio file exist on the CDN? HEAD first (cheap), ranged GET
 * as a fallback for servers that reject HEAD. Mirrors the original's
 * ownAudio download check (HTTP ok + audio content-type + non-trivial
 * size) without downloading the file.
 */
async function audioExists(url: string): Promise<boolean> {
  try {
    const head = await fetch(url, { method: "HEAD", signal: timeoutSignal(10000) });
    if (head.ok) {
      const type = head.headers.get("content-type") ?? "";
      return type.startsWith("audio/");
    }
    if (head.status !== 405 && head.status !== 501) return false;
  } catch {
    // fall through to the ranged GET
  }
  try {
    const res = await fetch(url, {
      headers: { range: "bytes=0-0" },
      signal: timeoutSignal(10000),
    });
    if (!res.ok && res.status !== 206) return false;
    const type = res.headers.get("content-type") ?? "";
    return type.startsWith("audio/");
  } catch {
    return false;
  }
}

async function handleSounds(args: {
  heroId: number;
  team: string | null;
  matchId: number;
  variant: number;
}): Promise<MatchCardSoundsResponse> {
  const patron =
    args.team === "Team1"
      ? { gender: "female", name: "Archmother" }
      : { gender: "male", name: "Hidden King" };
  const fail = (heroName: string, error: string | null): MatchCardSoundsResponse => ({
    heroName,
    heroLineUrl: null,
    heroLineVariant: null,
    patronName: patron.name,
    patronLineUrl: null,
    themeUrl: THEME_URL,
    error,
    patronUrl: null,
    heroUrl: null,
  });
  try {
    const asset = (await deadlockGet(`/v1/assets/heroes/${args.heroId}`)) as {
      name?: string;
      class_name?: string;
    };
    const heroName = asset.name ?? `Herói ${args.heroId}`;
    const codename = (asset.class_name ?? "").replace(/^hero_/, "");
    if (!/^[a-z0-9_]+$/.test(codename)) {
      return fail(heroName, "Não achei as falas desse herói na API comunitária.");
    }

    // Deterministic per match (same card, same line), rotated by the
    // user's "trocar fala" offset; missing variants fall through to the
    // next one so every hero ends up with a line.
    const start = (((args.matchId % 10) + args.variant) % 10 + 10) % 10;
    const prefixes =
      codename === "magician"
        ? [`${codename}_henry_select`, `${codename}_select`]
        : [`${codename}_select`, `${codename}_henry_select`];
    let heroLineUrl: string | null = null;
    let heroLineVariant: number | null = null;
    outer: for (let step = 0; step < 10; step++) {
      const index = ((start + step) % 10) + 1;
      const nn = String(index).padStart(2, "0");
      const files = [
        ...prefixes.map((prefix) => `${prefix}_${nn}`),
        ...[1, 2, 3, 4, 5].map((alt) => `${codename}_select_${nn}_alt_0${alt}`),
        `${codename}_henry_select_${nn}_a`,
      ];
      for (const file of files) {
        const url = `${DEADLOCK_SOUNDS_CDN}/vo/${codename}/${file}.mp3`;
        if (await audioExists(url)) {
          heroLineUrl = url;
          heroLineVariant = index;
          break outer;
        }
      }
    }

    let patronLineUrl: string | null = null;
    for (const file of [
      `patron_${patron.gender}_praise_${codename}`,
      `patron_${patron.gender}_praise_${codename}_alt`,
    ]) {
      const url = `${DEADLOCK_SOUNDS_CDN}/vo/announcer/${patron.gender}_patron/${file}.mp3`;
      if (await audioExists(url)) {
        patronLineUrl = url;
        break;
      }
    }

    return {
      heroName,
      heroLineUrl,
      heroLineVariant,
      patronName: patron.name,
      patronLineUrl,
      themeUrl: THEME_URL,
      error:
        heroLineUrl || patronLineUrl
          ? null
          : "Não consegui baixar as falas desse herói agora.",
      patronUrl: patronLineUrl,
      heroUrl: heroLineUrl,
    };
  } catch (e) {
    return {
      heroName: `Herói ${args.heroId}`,
      heroLineUrl: null,
      heroLineVariant: null,
      patronName: patron.name,
      patronLineUrl: null,
      themeUrl: null,
      error:
        e instanceof Error
          ? e.message
          : "Não consegui buscar as falas desse herói agora.",
      patronUrl: null,
      heroUrl: null,
    };
  }
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

function queryParam(query: VercelRequest["query"], name: string): string | null {
  const v = query?.[name];
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

const HOUR = 60 * 60;

/** Run one op through the Redis cache, storing only complete responses. */
function cachedOp<T extends { error: string | null }>(
  key: string,
  freshSeconds: number,
  load: () => Promise<T>,
  isOk: (data: T) => boolean,
): Promise<T> {
  return cached({
    key,
    freshSeconds,
    load: () =>
      upstream.run({ failures: 0 }, async () => {
        const data = await load();
        const quality: Quality = !isOk(data)
          ? "failed"
          : upstream.getStore()?.failures
            ? "usable"
            : "complete";
        return { data, quality };
      }),
  });
}

const isAvailable = (d: { available: boolean }): boolean => d.available;

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  // Everything here sits behind the login: no shared cache may keep it.
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method === "OPTIONS") {
    res.status(204).json({});
    return;
  }
  if (req.method !== "GET") {
    res.status(405).json({ error: { code: "method_not_allowed", message: "Usa GET com ?op=..." } });
    return;
  }

  // Portão de login: exige sessão válida e conta aprovada antes de
  // qualquer op (401 sem sessão, 403 conta pendente/rejeitada, 503 sem
  // o banco de contas — o mesmo envelope de erro do resto da API).
  try {
    await requireSession(req);
  } catch (e) {
    if (e instanceof AuthApiError) {
      res.status(e.status).json({ error: { code: e.code, message: e.message } });
      return;
    }
    throw e;
  }

  const op = queryParam(req.query, "op") ?? "";
  try {
    if (op === "stats") {
      const steamId = queryParam(req.query, "steamId");
      const accountIdRaw = queryParam(req.query, "accountId");
      let accountId: number;
      if (accountIdRaw !== null && accountIdRaw !== "") {
        accountId = Number(accountIdRaw);
        if (!Number.isSafeInteger(accountId) || accountId <= 0) {
          throw new ApiError(400, "invalid_account_id", "Informa um accountId válido (número inteiro positivo).");
        }
      } else if (steamId !== null && steamId !== "") {
        if (!/^\d{17}$/.test(steamId.trim())) {
          throw new ApiError(400, "invalid_steamid", "Informa um SteamID64 válido (17 dígitos) ou um accountId.");
        }
        try {
          accountId = steamIdToAccountId(steamId.trim());
        } catch (e) {
          throw new ApiError(400, "invalid_steamid", e instanceof Error ? e.message : "SteamID inválido.");
        }
      } else {
        throw new ApiError(
          400,
          "missing_account",
          "Informa steamId (SteamID64) ou accountId (SteamID64 − 76561197960265728).",
        );
      }
      const stats = await cachedOp(
        `stats:${accountId}`,
        6 * HOUR,
        () => handleStats(accountId),
        (d) => d.available && !d.partial,
      );
      res.status(200).json(stats);
      return;
    }

    if (op === "hero-meta") {
      const heroId = Number(queryParam(req.query, "heroId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      res.status(200).json(
        await cachedOp(`hero-meta:${heroId}`, 24 * HOUR, () => handleHeroMeta(heroId), isAvailable),
      );
      return;
    }

    if (op === "build-detail") {
      const heroId = Number(queryParam(req.query, "heroId"));
      const buildId = Number(queryParam(req.query, "buildId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      if (!Number.isInteger(buildId) || buildId < 1) {
        throw new ApiError(400, "invalid_build_id", "Informa um buildId válido.");
      }
      res.status(200).json(
        await cachedOp(`build-detail:${heroId}:${buildId}`, 24 * HOUR, () => handleBuildDetail(heroId, buildId), isAvailable),
      );
      return;
    }

    if (op === "hero-roster") {
      res.status(200).json(
        await cachedOp(`hero-roster`, 24 * HOUR, () => handleHeroRoster(), isAvailable),
      );
      return;
    }

    if (op === "hero-profile") {
      const heroId = Number(queryParam(req.query, "heroId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      res.status(200).json(
        await cachedOp(`hero-profile:${heroId}`, 24 * HOUR, () => handleHeroProfile(heroId), isAvailable),
      );
      return;
    }

    if (op === "hero-counters") {
      const heroId = Number(queryParam(req.query, "heroId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      res.status(200).json(
        await cachedOp(`hero-counters:${heroId}`, 24 * HOUR, () => handleHeroCounters(heroId), isAvailable),
      );
      return;
    }

    if (op === "hero-synergy") {
      const heroId = Number(queryParam(req.query, "heroId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      res.status(200).json(
        await cachedOp(`hero-synergy:${heroId}`, 24 * HOUR, () => handleHeroSynergy(heroId), isAvailable),
      );
      return;
    }

    if (op === "hero-max-first") {
      const heroId = Number(queryParam(req.query, "heroId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      res.status(200).json(
        await cachedOp(`hero-max-first:${heroId}`, 24 * HOUR, () => handleHeroMaxFirst(heroId), isAvailable),
      );
      return;
    }

    if (op === "hero-vs-items") {
      const heroId = Number(queryParam(req.query, "heroId"));
      const enemyHeroId = Number(queryParam(req.query, "enemyId"));
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      if (!Number.isInteger(enemyHeroId) || enemyHeroId < 1 || enemyHeroId > 255) {
        throw new ApiError(400, "invalid_hero_id", "Informa um enemyId válido.");
      }
      if (enemyHeroId === heroId) {
        throw new ApiError(400, "invalid_hero_id", "enemyId tem que ser outro herói.");
      }
      res.status(200).json(
        await cachedOp(`hero-vs-items:${heroId}:${enemyHeroId}`, 24 * HOUR, () => handleHeroVsItems(heroId, enemyHeroId), isAvailable),
      );
      return;
    }

    if (op === "sounds") {
      const heroId = Number(queryParam(req.query, "heroId"));
      const matchId = Number(queryParam(req.query, "matchId"));
      const team = queryParam(req.query, "team");
      const variant = Number(queryParam(req.query, "variant") ?? "0");
      if (!Number.isInteger(heroId) || heroId < 1 || heroId > 100000) {
        throw new ApiError(400, "invalid_hero_id", "Informa um heroId válido.");
      }
      if (!Number.isInteger(matchId) || matchId < 0) {
        throw new ApiError(400, "invalid_match_id", "Informa um matchId válido.");
      }
      if (!Number.isInteger(variant) || variant < 0 || variant > 20) {
        throw new ApiError(400, "invalid_variant", "variant vai de 0 a 20.");
      }
      res.status(200).json(
        await cachedOp(
          `sounds:${heroId}:${team === "Team1" ? 1 : 0}:${((matchId % 10) + variant) % 10}`,
          24 * HOUR,
          () => handleSounds({ heroId, team, matchId, variant }),
          (d) => d.heroLineUrl !== null && d.patronLineUrl !== null,
        ),
      );
      return;
    }

    res.status(400).json({
      error: { code: "unknown_op", message: "Op desconhecida. Usa ?op=stats, ?op=hero-meta, ?op=build-detail, ?op=hero-roster, ?op=hero-profile, ?op=hero-counters, ?op=hero-synergy, ?op=hero-max-first, ?op=hero-vs-items ou ?op=sounds." },
    });
  } catch (e) {
    if (e instanceof ApiError) {
      res.status(e.status).json({ error: { code: e.code, message: e.message } });
      return;
    }
    const isTimeout = e instanceof Error && e.name === "AbortError";
    res.status(isTimeout ? 504 : 500).json({
      error: {
        code: isTimeout ? "upstream_timeout" : "internal_error",
        message: isTimeout
          ? "A API do Deadlock demorou demais para responder. Tenta de novo."
          : "Algo deu errado ao falar com a API do Deadlock. Tenta de novo.",
      },
    });
  }
}
