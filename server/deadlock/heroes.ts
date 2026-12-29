import { deadlockGet, numField, shopCatalog } from "./client.js";
import { HERO_LORE_PT } from "./lorePt.js";
import type { MetaWindow } from "./window.js";

// ---------------------------------------------------------------------------
// Deadlock hero glossary (new tab "Deadlock").
//
// All six ops share the Season 2 window (window.ts) so win/pick/KDA,
// counters and synergy are comparable with hero-meta. Analytics refresh
// daily upstream, so every response is cached for 24h; the
// client also caches per hero in localStorage, like hero-meta.
//
//   hero-roster    hero-stats + hero-ban-stats + assets/heroes (1 call
//                  each, all 44 playable heroes at once)
//   hero-profile   assets/heroes/{id} (en + pt-BR, só para a história)
//                  + assets/items/by-hero-id/{id}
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

interface HeroRosterHero {
  heroId: number;
  name: string;
  complexity: number | null;
  heroType: string | null;
  tags: string[];
  gunTag: string | null;
  iconUrl: string | null;
  cardUrl: string | null;
  /** Letreiro oficial do nome, em SVG branco. */
  nameUrl: string | null;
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

export interface HeroRosterResponse {
  available: boolean;
  error: string | null;
  heroes: HeroRosterHero[];
  /** Total matches (all heroes) in the window — pick % base. */
  totalMatches: number;
  windowStart: string | null;
  updatedAt: string | null;
}

export async function handleHeroRoster(w: MetaWindow): Promise<HeroRosterResponse> {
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
      deadlockGet(`/v1/analytics/hero-stats?${w.query}`),
      deadlockGet(`/v1/analytics/hero-ban-stats?${w.query}`),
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
        cardUrl: images.icon_hero_card_webp ?? images.icon_hero_card ?? null,
        nameUrl: images.name_image ?? null,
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
      windowStart: new Date(w.since * 1000).toISOString(),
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

export interface HeroProfileResponse {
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

export async function handleHeroProfile(heroId: number): Promise<HeroProfileResponse> {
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
    const [heroRaw, abilitiesRaw, heroPtRaw] = await Promise.all([
      deadlockGet(`/v1/assets/heroes/${heroId}`),
      deadlockGet(`/v1/assets/items/by-hero-id/${heroId}`),
      // Só a história sai daqui: nomes e habilidades seguem como no app.
      deadlockGet(`/v1/assets/heroes/${heroId}?language=brazilian`).catch(() => null),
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
    const descriptionPt = ((heroPtRaw as Record<string, unknown> | null)?.description ??
      {}) as Record<string, unknown>;
    const loreOf = (d: Record<string, unknown>): string | null =>
      typeof d.lore === "string" && d.lore.trim() ? stripHtml(d.lore) : null;
    const lore = HERO_LORE_PT[heroId] ?? loreOf(descriptionPt) ?? loreOf(description);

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
      cardUrl: images.icon_hero_card_webp ?? images.icon_hero_card ?? null,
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

export interface HeroCountersResponse {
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

export async function handleHeroCounters(heroId: number, w: MetaWindow): Promise<HeroCountersResponse> {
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
      `/v1/analytics/hero-counter-stats?same_lane_filter=true&${w.query}&min_matches=100`,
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
      windowStart: new Date(w.since * 1000).toISOString(),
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

export interface HeroSynergyResponse {
  heroId: number;
  available: boolean;
  error: string | null;
  /** Top 5 duos by win rate, best first. */
  topDuos: HeroSynergyRow[];
  windowStart: string | null;
  updatedAt: string | null;
}

export async function handleHeroSynergy(heroId: number, w: MetaWindow): Promise<HeroSynergyResponse> {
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
      `/v1/analytics/hero-synergy-stats?same_lane_filter=true&${w.query}&min_matches=100`,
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
      windowStart: new Date(w.since * 1000).toISOString(),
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

export interface HeroMaxFirstResponse {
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

export async function handleHeroMaxFirst(heroId: number, w: MetaWindow): Promise<HeroMaxFirstResponse> {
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
        `/v1/analytics/ability-max-first-stats?hero_id=${heroId}&${w.query}&min_matches=${w.minMatches}`,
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
      windowStart: new Date(w.since * 1000).toISOString(),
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

export interface HeroVsItemsResponse {
  heroId: number;
  enemyHeroId: number;
  available: boolean;
  error: string | null;
  /** Top 8 items by matches bought, most bought first. */
  items: HeroVsItem[];
  windowStart: string | null;
  updatedAt: string | null;
}

export async function handleHeroVsItems(
  heroId: number,
  enemyHeroId: number,
  w: MetaWindow,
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
      `/v1/analytics/item-stats?hero_id=${heroId}&enemy_hero_ids=${enemyHeroId}&bucket=hero&min_matches=${w.minMatches}&${w.query}`,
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
    const shop = await shopCatalog();
    const items = rows.flatMap((row): HeroVsItem[] => {
      const asset = shop.get(row.itemId);
      const total = row.wins + row.losses;
      return asset
        ? [{
            itemId: row.itemId,
            ...asset,
            matches: row.matches,
            wins: row.wins,
            winRate: total > 0 ? row.wins / total : 0,
            avgBuyTimeS: row.avgBuyTimeS > 0 ? row.avgBuyTimeS : null,
          }]
        : [];
    });
    return {
      heroId,
      enemyHeroId,
      available: true,
      error: null,
      items,
      windowStart: new Date(w.since * 1000).toISOString(),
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
