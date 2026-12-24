import { mapLimit } from "../http.js";
import { deadlockGet, heroCatalog, shopCatalog } from "./client.js";
import { fetchPlayerMatches } from "./player.js";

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
export interface DeadlockMatch {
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

export interface HeroItems {
  heroId: number;
  matches: number;
  items: { itemId: number; matches: number }[];
}

export interface DeadlockStatsResponse {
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
  const catalogPromise = shopCatalog();
  // Awaited after the walk; this only avoids an unhandled rejection if the walk throws first.
  catalogPromise.catch(() => undefined);
  // Matches are fetched in blocks of ids, in parallel: walking a long
  // history page by page took ~25 s, blocks take ~3 s.
  const BLOCK = 250;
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
  const ids = (await fetchPlayerMatches(accountId)).filter((m) => m.mode !== "brawl").map((m) => m.id);
  const blocks: { newest: number; oldest: number }[] = [];
  for (let i = 0; i < ids.length; i += BLOCK) {
    const block = ids.slice(i, i + BLOCK);
    blocks.push({ newest: block[0]!, oldest: block[block.length - 1]! });
  }
  const pages = await mapLimit(blocks, 4, ({ newest, oldest }) =>
    deadlockGet(
      `/v1/matches/metadata?account_ids=${accountId}&game_mode=normal&only_filtered_players=true&include_player_items=true&include_info=true&include_player_info=true&include_player_kda=true&include_player_final_stats=true&limit=1000&order_by=match_id&order_direction=desc&max_match_id=${newest}&min_match_id=${oldest}`,
    ),
  );
  for (const raw of pages) {
    const matches = (Array.isArray(raw) ? raw : []) as MatchPage;
    for (const match of matches) {
      if (typeof match.match_id === "number") {
        if (seenMatchIds.has(match.match_id)) continue;
        seenMatchIds.add(match.match_id);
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

export async function handleStats(accountId: number): Promise<DeadlockStatsResponse> {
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
    const heroAssets = await heroCatalog().catch(() => null);
    const heroes = played.map((r): DeadlockHero => {
      const asset = heroAssets?.get(r.hero_id);
      return {
        heroId: r.hero_id,
        name: asset?.name ?? `Herói ${r.hero_id}`,
        iconUrl: asset?.iconUrl ?? null,
        cardUrl: asset?.cardUrl ?? null,
        matches: r.matches_played,
        wins: r.wins,
        winRate: r.matches_played > 0 ? r.wins / r.matches_played : 0,
        kda: (r.kills + r.assists) / Math.max(r.deaths, 1),
        lastPlayed: r.last_played ?? null,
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
