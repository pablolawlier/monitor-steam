import { remember } from "../responseCache.js";
import { DAY, abilityCatalog, deadlockGet, heroCatalog, numField, rowsOf, shopCatalog } from "./client.js";
import type { MetaWindow } from "./window.js";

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
// All share the same window (period + minimum rank, see window.ts, so the
// pick % denominator and the item/build windows always line up). Pick
// % = player-matches where the item was bought ÷ total player-matches
// with the hero in the same window. Analytics refresh daily on the
// community API side, so the response is cached for 24h.
// ---------------------------------------------------------------------------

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
  /** Win probability added vs. other items bought in the same situation
   *  (percentage points), or null when the experimental API has none. */
  impact: { value: number; low: number; high: number } | null;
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

export interface HeroMetaResponse {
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

async function buildName(heroId: number, buildId: number): Promise<string> {
  try {
    return await remember(`build-name:${buildId}`, 7 * DAY, async () => {
      const build = (await deadlockGet(`/v1/builds/${heroId}/${buildId}`)) as {
        hero_build?: { name?: string };
      };
      if (!build.hero_build?.name) throw new Error("Build sem nome.");
      return build.hero_build.name;
    });
  } catch {
    return `Build #${buildId}`; // a deleted/renamed build keeps its id as the name
  }
}

export async function handleHeroMeta(heroId: number, w: MetaWindow): Promise<HeroMetaResponse> {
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
    // The impact endpoint only looks back 62 days.
    const impactSince = Math.max(w.since, Math.floor(Date.now() / 1000 / DAY - 60) * DAY);
    const [itemStatsRaw, buildStatsRaw, orderStatsRaw, heroStatsRaw, impactRaw, shop, abilityNames, heroNames] =
      await Promise.all([
        deadlockGet(
          `/v1/analytics/item-stats?hero_id=${heroId}&bucket=hero&min_matches=${w.minMatches}&${w.query}`,
        ),
        deadlockGet(
          `/v1/analytics/hero-build-stats?hero_ids=${heroId}&min_matches=${w.minMatches}&${w.query}`,
        ),
        deadlockGet(
          `/v1/analytics/ability-order-stats?hero_id=${heroId}&min_matches=${w.minMatches}&${w.query}`,
        ),
        deadlockGet(`/v1/analytics/hero-stats?${w.query}`),
        deadlockGet(
          `/v1/analytics/item-wpa-stats?hero_ids=${heroId}&min_unix_timestamp=${impactSince}${w.minBadge ? `&min_average_badge=${w.minBadge}` : ""}`,
        ).catch(() => null),
        shopCatalog(),
        abilityCatalog(),
        heroCatalog(),
      ]);
    const heroName = heroNames.get(heroId)?.name ?? `Herói ${heroId}`;
    const impactById = new Map(rowsOf(impactRaw).map((r) => [numField(r.item_id), r]));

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
    const items = itemRows.flatMap((row): HeroMetaItem[] => {
      // Shop upgrades only (guards against any ability id slipping in).
      const asset = shop.get(row.itemId);
      if (!asset) return [];
      const total = row.wins + row.losses;
      const impact = impactById.get(row.itemId);
      return [{
        itemId: row.itemId,
        ...asset,
        matches: row.matches,
        wins: row.wins,
        winRate: total > 0 ? row.wins / total : 0,
        pickRate: row.matches / heroMatchesTotal,
        avgBuyTimeS: row.avgBuyTimeS > 0 ? row.avgBuyTimeS : null,
        sellRate: row.matches > 0 ? row.sold / row.matches : null,
        avgSellTimeS: row.avgSellTimeS > 0 ? row.avgSellTimeS : null,
        avgBuyTimeRelative: row.avgBuyTimeRelative > 0 ? row.avgBuyTimeRelative / 100 : null,
        impact:
          typeof impact?.wpa === "number"
            ? { value: impact.wpa, low: numField(impact.wpa_low), high: numField(impact.wpa_high) }
            : null,
      }];
    });

    // --- Builds: top 5 by matches; names rarely change, so they are kept. ---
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
    const builds = await Promise.all(
      buildRows.map(async (row): Promise<HeroMetaBuild> => {
        const total = row.wins + row.losses;
        return {
          buildId: row.buildId,
          name: await buildName(heroId, row.buildId),
          matches: row.matches,
          wins: row.wins,
          winRate: total > 0 ? row.wins / total : 0,
          players: row.players,
        };
      }),
    );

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
      windowStart: new Date(w.since * 1000).toISOString(),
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
  /** O que o autor escreveu sobre o item. */
  note: string | null;
}

interface BuildDetailCategory {
  name: string;
  description: string | null;
  items: BuildDetailItem[];
}

export interface BuildDetailResponse {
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
  if (raw === "#Citadel_HeroBuilds_Lane") return "Fase de lane";
  if (raw === "#Citadel_HeroBuilds_EarlyGame" || raw === "#Citadel_HeroBuilds_Early") return "Início de jogo";
  if (raw === "#Citadel_HeroBuilds_MidGame" || raw === "#Citadel_HeroBuilds_Mid") return "Meio de jogo";
  if (raw === "#Citadel_HeroBuilds_LateGame" || raw === "#Citadel_HeroBuilds_Late") return "Fim de jogo";
  // Chave do jogo ainda sem tradução: melhor "Core Items" que a chave crua.
  return raw.replace(/^#Citadel_HeroBuilds_(.+)$/, (_, key: string) => key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"));
}

export async function handleBuildDetail(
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
            mods?: { ability_id?: number; annotation?: string | null }[];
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
        name: buildCategoryLabel(c.name?.trim() || "Itens"),
        description: c.description ?? null,
        mods: (c.mods ?? []).flatMap((m) =>
          typeof m.ability_id === "number" && m.ability_id > 0 ? [{ id: m.ability_id, note: m.annotation?.trim() || null }] : [],
        ),
      }))
      .filter((c) => c.mods.length > 0);
    if (categoriesRaw.length === 0) {
      return fail("Essa build não tem itens listados na API comunitária.");
    }

    const [shop, abilities] = await Promise.all([shopCatalog(), abilityCatalog()]);
    const resolve = ({ id, note }: { id: number; note: string | null }): BuildDetailItem | null => {
      const item = shop.get(id);
      if (item) return { itemId: id, ...item, kind: "upgrade", note };
      const ability = abilities.get(id);
      return ability ? { itemId: id, ...ability, slotType: null, tier: null, kind: "ability", note } : null;
    };

    const categories: BuildDetailCategory[] = categoriesRaw
      .map((c) => ({
        name: c.name,
        description: c.description,
        items: c.mods
          .map(resolve)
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
