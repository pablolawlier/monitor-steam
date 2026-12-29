// Tela de builds: a lista de um herói e as análises de uma build.
//
// A listagem geral da API (`/v1/builds?hero_id=`) tem dezenas de MB e quase
// não cobre as builds em uso, então nome e autor vêm build a build.

import type { BuildListResponse, BuildRow, BuildStatsResponse, BuildStyle } from "../../shared/deadlock.js";
import { remember } from "../responseCache.js";
import { DAY, abilityCatalog, deadlockGet, heroCatalog, numField, rowsOf, shopCatalog } from "./client.js";
import type { MetaWindow } from "./window.js";

const MAX_BUILDS = 80;
const MIN_MATCHES = 20;
const WEEK = 7 * DAY;

export const BUILD_MODES = ["todas", "ranked", "unranked"] as const;
export type BuildMode = (typeof BUILD_MODES)[number];

/** Duração da partida: curta, média ou longa, nos limites da API (segundos). */
const DURATIONS = {
  todas: "",
  curta: "&max_duration_s=1199",
  media: "&min_duration_s=1200&max_duration_s=2399",
  longa: "&min_duration_s=2400",
} as const;
export type BuildDuration = keyof typeof DURATIONS;
export const BUILD_DURATIONS = Object.keys(DURATIONS) as BuildDuration[];

type Row = Record<string, unknown>;
const sum = (rows: Row[], field: string): number => rows.reduce((n, r) => n + numField(r[field]), 0);
const ratio = (a: number, b: number): number => (b > 0 ? a / b : 0);

function windowQuery(w: MetaWindow, mode: BuildMode, duration: BuildDuration, since = w.since): string {
  return `min_unix_timestamp=${since}${w.minBadge ? `&min_average_badge=${w.minBadge}` : ""}${mode === "todas" ? "" : `&match_mode=${mode}`}${DURATIONS[duration]}`;
}

/** Sites que publicam builds montadas a partir de estatísticas. */
const GENERATORS = /tracklock\.gg|deadlocklabs\.gg|deadlocked\.gg|lockmeta|cursedapple\.gg|blitz\.?gg|buildlock\.io/i;
/** Nota automática: porcentagem junto de vitória, escolha ou amostra. */
const isStatNote = (note: string): boolean =>
  /\d\s*%/.test(note) && /\b(wr|win ?rate|wins?|winning|pick(ed|s| rate)?|buy rate|bought|purchased?|matches|games|popularity)\b/i.test(note);

const modsOf = (info: Row): Row[] =>
  rowsOf((info.details as { mod_categories?: unknown } | undefined)?.mod_categories).flatMap((c) => rowsOf(c.mods));

/** Compara as builds que trazem cada item com as que não trazem, com peso
 *  pelas partidas. Item em quase todas ou quase nenhuma não separa nada. */
export function itemGaps(builds: { matches: number; wins: number; items: Set<number> }[]): { itemId: number; builds: number; share: number; gain: number }[] {
  const matches = builds.reduce((n, b) => n + b.matches, 0);
  const wins = builds.reduce((n, b) => n + b.wins, 0);
  const by = new Map<number, { builds: number; matches: number; wins: number }>();
  for (const b of builds) {
    for (const id of b.items) {
      const t = by.get(id) ?? { builds: 0, matches: 0, wins: 0 };
      by.set(id, { builds: t.builds + 1, matches: t.matches + b.matches, wins: t.wins + b.wins });
    }
  }
  return [...by]
    .map(([itemId, t]) => ({ itemId, builds: t.builds, share: ratio(t.matches, matches), gain: ratio(t.wins, t.matches) - ratio(wins - t.wins, matches - t.matches) }))
    .filter((i) => i.builds >= 3 && builds.length - i.builds >= 3 && i.share >= 0.1 && i.share <= 0.9)
    .sort((a, b) => b.gain - a.gain);
}

/** Quem escreveu a build: gente ou ferramenta, e quanto foi anotado. */
export function authorship(info: Row): { generated: boolean; noted: number } {
  const items = new Set<number>();
  const written = new Set<number>();
  const automatic = new Set<number>();
  for (const mod of modsOf(info)) {
    const id = numField(mod.ability_id);
    const note = text(mod.annotation);
    items.add(id);
    if (note) (isStatNote(note) ? automatic : written).add(id);
  }
  return {
    generated: GENERATORS.test(`${text(info.name) ?? ""} ${text(info.description) ?? ""}`) || (automatic.size >= 3 && automatic.size > written.size),
    noted: ratio(written.size, items.size),
  };
}

/** Totais de uma ou mais builds viram médias (com peso pelas partidas). */
export function styleOf(rows: Row[]): BuildStyle {
  const matches = sum(rows, "matches");
  const minutes = sum(rows, "total_duration_s") / 60;
  const each = (field: string) => ratio(sum(rows, field), matches);
  const perMin = (field: string) => ratio(sum(rows, field), minutes);
  const hit = sum(rows, "total_shots_hit");
  return {
    kda: ratio(sum(rows, "total_kills") + sum(rows, "total_assists"), Math.max(sum(rows, "total_deaths"), 1)),
    kills: each("total_kills"),
    deaths: each("total_deaths"),
    assists: each("total_assists"),
    damagePerMin: perMin("total_player_damage"),
    takenPerMin: perMin("total_player_damage_taken"),
    accuracy: ratio(hit, hit + sum(rows, "total_shots_missed")),
    headshots: ratio(sum(rows, "total_hero_bullets_hit_crit"), sum(rows, "total_hero_bullets_hit")),
    soulsPerMin: perMin("total_net_worth"),
    lastHits: each("total_last_hits"),
    denies: each("total_denies"),
    objectiveDamage: each("total_boss_damage"),
    level: each("total_level"),
    durationS: each("total_duration_s"),
    healingPerMin: perMin("total_self_healing"),
    mitigatedPerMin: perMin("total_damage_mitigated"),
    maxHealth: each("total_max_health"),
  };
}

/** Roda `work` em todos, poucos por vez, para não estourar o limite da API. */
async function pool<T, R>(list: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, list.length) }, async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await work(list[i]!);
      }
    }),
  );
  return out;
}

async function buildInfo(heroId: number, buildId: number): Promise<Row> {
  const raw = (await deadlockGet(`/v1/builds/${heroId}/${buildId}`).catch(() => null)) as { hero_build?: Row } | null;
  return raw?.hero_build ?? {};
}

async function steamNames(ids: number[]): Promise<Map<number, Row>> {
  if (ids.length === 0) return new Map();
  const rows = rowsOf(await deadlockGet(`/v1/players/steam?account_ids=${ids.join(",")}`).catch(() => []));
  return new Map(rows.map((p) => [numField(p.account_id), p]));
}
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

export async function handleBuildList(heroId: number, w: MetaWindow, mode: BuildMode, duration: BuildDuration): Promise<BuildListResponse> {
  const empty: BuildListResponse = {
    available: false, error: null, builds: [], totalBuilds: 0, totalMatches: 0, totalWins: 0, average: null, items: [], windowStart: null,
  };
  try {
    const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
    const base = `/v1/analytics/hero-build-stats?hero_ids=${heroId}`;
    const [statsRaw, weeksRaw, recentRaw, shop] = await Promise.all([
      deadlockGet(`${base}&min_matches=${MIN_MATCHES}&include_performance=true&${windowQuery(w, mode, duration)}`),
      deadlockGet(`${base}&bucket=start_time_week&min_matches=10&${windowQuery(w, mode, duration, Math.max(w.since, today - 5 * WEEK))}`).catch(() => []),
      deadlockGet(`${base}&min_matches=3&${windowQuery(w, mode, duration, Math.max(w.since, today - WEEK))}`).catch(() => []),
      shopCatalog(),
    ]);
    const all = rowsOf(statsRaw).filter((r) => numField(r.hero_build_id) > 0 && numField(r.matches) > 0);
    if (all.length === 0) return { ...empty, error: "Nenhuma build com partidas suficientes nesse recorte. Tenta outro rank, período ou duração." };

    const top = all.sort((a, b) => numField(b.matches) - numField(a.matches)).slice(0, MAX_BUILDS);
    const infos = await pool(top, 12, (r) => buildInfo(heroId, numField(r.hero_build_id)));
    const names = await steamNames([...new Set(infos.map((b) => numField(b.author_account_id)).filter((id) => id > 0))]);

    const totalMatches = sum(all, "matches");
    const recent = rowsOf(recentRaw);
    const recentTotal = sum(recent, "matches");
    // Períodos com menos de 7 dias não têm "antes" para comparar.
    const earlierTotal = totalMatches - recentTotal;
    const recentBy = new Map(recent.map((r) => [numField(r.hero_build_id), numField(r.matches)]));
    const weekRows = rowsOf(weeksRaw);
    const starts = [...new Set(weekRows.map((r) => numField(r.bucket)))].sort((a, b) => a - b);
    const weekBy = new Map(weekRows.map((r) => [`${numField(r.hero_build_id)}:${numField(r.bucket)}`, r]));

    const builds = top.map((r, i): BuildRow => {
      const buildId = numField(r.hero_build_id);
      const info = infos[i] ?? {};
      const matches = numField(r.matches);
      return {
        buildId,
        name: text(info.name) ?? `Build #${buildId}`,
        author: text(names.get(numField(info.author_account_id))?.personaname),
        language: typeof info.language === "number" ? info.language : null,
        tags: Array.isArray(info.tags) ? [...new Set(info.tags.filter((t): t is number => typeof t === "number"))] : [],
        ...authorship(info),
        updatedAt: numField(info.last_updated_timestamp) || null,
        matches,
        wins: numField(r.wins),
        players: numField(r.players),
        weeks: starts.map((start) => {
          const week = weekBy.get(`${buildId}:${start}`);
          return week ? ratio(numField(week.wins), numField(week.matches)) : null;
        }),
        pickShift: recentTotal > 0 && earlierTotal > totalMatches / 20
          ? (recentBy.get(buildId) ?? 0) / recentTotal - Math.max(0, matches - (recentBy.get(buildId) ?? 0)) / earlierTotal
          : null,
        style: styleOf([r]),
      };
    });
    return {
      available: true,
      error: null,
      builds,
      totalBuilds: all.length,
      totalMatches,
      totalWins: sum(all, "wins"),
      average: styleOf(all),
      // Build que a API não devolveu fica fora: não sei que itens ela tem.
      items: itemGaps(top.flatMap((r, i) => {
        const items = new Set(modsOf(infos[i] ?? {}).map((m) => numField(m.ability_id)).filter((id) => shop.has(id)));
        return items.size > 0 ? [{ matches: numField(r.matches), wins: numField(r.wins), items }] : [];
      })).map((g) => ({ ...g, name: shop.get(g.itemId)?.name ?? "Item", iconUrl: shop.get(g.itemId)?.iconUrl ?? null })),
      windowStart: new Date(w.since * 1000).toISOString(),
    };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : "Não consegui buscar as builds agora." };
  }
}

/** Segundo da partida -> almas médias, em pontos com amostra suficiente. */
function soulsBy(raw: unknown): [number, number][] {
  return rowsOf(raw)
    .filter((r) => numField(r.samples) >= 30 && numField(r.net_worth_avg) > 0 && numField(r.game_time) <= 2400)
    .map((r) => [numField(r.game_time), numField(r.net_worth_avg)]);
}

interface Node { path: number[]; matches: number; winRate: number }

/** Desce a árvore sempre pelo ramo mais seguido, enquanto ele ainda vale
 *  para metade das partidas. Para em 12 pontos: além disso só entram
 *  partidas longas, e a taxa de vitória deixa de falar da ordem. */
export function commonPath(nodes: Node[], total: number): Node | null {
  let best: Node | null = null;
  for (let depth = 1; depth <= 12; depth++) {
    const prefix: number[] = best?.path ?? [];
    const next = nodes
      .filter((n) => n.path.length === depth && prefix.every((id, i) => n.path[i] === id))
      .sort((a, b) => b.matches - a.matches)[0];
    if (!next || next.matches < total / 2) return best;
    best = next;
  }
  return best;
}

const LENGTHS = [[0, 20], [20, 30], [30, 40], [40, null]] as const;

export async function handleBuildStats(heroId: number, buildId: number, w: MetaWindow, mode: BuildMode, duration: BuildDuration): Promise<BuildStatsResponse> {
  const empty: BuildStatsResponse = {
    available: false, error: null, matches: 0, winRate: 0, items: [], souls: [], skillOrder: null, firstPoints: null, matchups: [], durations: [], players: [],
  };
  try {
    const q = `hero_build_id=${buildId}&${windowQuery(w, mode, duration)}`;
    const soft = (path: string) => deadlockGet(path).catch(() => []);
    const [lengthsRaw, itemsRaw, treeRaw, enemiesRaw, playersRaw, curveRaw, heroSouls, info, shop, abilities, heroes] = await Promise.all([
      deadlockGet(`/v1/analytics/hero-build-stats?hero_ids=${heroId}&bucket=duration&min_matches=1&${q}`),
      soft(`/v1/analytics/item-stats?hero_ids=${heroId}&min_matches=1&${q}`),
      soft(`/v1/analytics/ability-order-tree?hero_id=${heroId}&min_matches=5&${q}`),
      soft(`/v1/analytics/hero-counter-stats?same_lane_filter=false&min_matches=10&${q}`),
      soft(`/v1/analytics/scoreboards/players?sort_by=matches&hero_id=${heroId}&min_matches=1&limit=8&${q}`),
      soft(`/v1/analytics/player-performance-curve?resolution=0&hero_ids=${heroId}&${q}`),
      // A curva do herói é a mesma para todas as builds do recorte.
      remember(`hero-souls:${heroId}:${mode}:${duration}:${w.key}`, DAY, async () =>
        soulsBy(await deadlockGet(`/v1/analytics/player-performance-curve?resolution=0&hero_ids=${heroId}&${windowQuery(w, mode, duration)}`)),
      ).catch((): [number, number][] => []),
      buildInfo(heroId, buildId),
      shopCatalog(),
      abilityCatalog(),
      heroCatalog(),
    ]);
    const lengths = rowsOf(lengthsRaw);
    const matches = sum(lengths, "matches");
    const wins = sum(lengths, "wins");
    if (matches === 0) return { ...empty, error: "Essa build não tem partidas nesse recorte. Tenta outro rank ou período." };

    const items = rowsOf(itemsRaw).flatMap((r) => {
      const item = shop.get(numField(r.item_id));
      const n = numField(r.matches);
      if (!item || n / matches < 0.01) return [];
      const without = matches - n;
      return [{
        itemId: numField(r.item_id),
        name: item.name,
        iconUrl: item.iconUrl,
        bought: Math.min(1, n / matches),
        avgBuyTimeS: numField(r.avg_buy_time_s) || null,
        winWith: ratio(numField(r.wins), n),
        winWithout: without >= MIN_MATCHES ? (wins - numField(r.wins)) / without : null,
      }];
    }).sort((a, b) => b.bought - a.bought);

    const nodes = rowsOf(treeRaw).map((r): Node => ({
      path: Array.isArray(r.abilities) ? r.abilities.filter((id): id is number => typeof id === "number") : [],
      matches: numField(r.matches),
      winRate: ratio(numField(r.wins), numField(r.matches)),
    }));
    const path = commonPath(nodes, matches);
    const order = (info.details as { ability_order?: { currency_changes?: unknown } } | undefined)?.ability_order?.currency_changes;
    const written = rowsOf(order).map((c) => numField(c.ability_id)).slice(0, 4);
    const followed = written.length === 4 ? nodes.find((n) => n.path.length === 4 && n.path.every((id, i) => id === written[i])) : undefined;

    const scores = rowsOf(playersRaw);
    const names = await steamNames(scores.map((r) => numField(r.account_id)).filter((id) => id > 0));

    return {
      available: true,
      error: null,
      matches,
      winRate: wins / matches,
      items,
      souls: soulsBy(curveRaw).flatMap(([at, build]) => {
        const hero = heroSouls.find(([t]) => t === at)?.[1];
        return hero ? [{ minute: at / 60, build, hero }] : [];
      }),
      skillOrder: path && path.path.length >= 4
        ? {
            abilities: [...new Set(path.path)].map((id) => ({ id, name: abilities.get(id)?.name ?? "Habilidade", iconUrl: abilities.get(id)?.iconUrl ?? null })),
            points: path.path,
            share: path.matches / matches,
            winRate: path.winRate,
          }
        : null,
      firstPoints: followed ? { share: followed.matches / matches, winRate: followed.winRate } : null,
      matchups: rowsOf(enemiesRaw).filter((r) => numField(r.hero_id) === heroId).flatMap((r) => {
        const enemy = heroes.get(numField(r.enemy_hero_id));
        const n = numField(r.matches_played);
        return enemy && n > 0
          ? [{ heroId: numField(r.enemy_hero_id), name: enemy.name, iconUrl: enemy.iconUrl, matches: n, winRate: numField(r.wins) / n }]
          : [];
      }),
      durations: LENGTHS.map(([fromMin, toMin]) => {
        const rows = lengths.filter((r) => numField(r.bucket) >= fromMin * 60 && (toMin === null || numField(r.bucket) < toMin * 60));
        return { fromMin, toMin, matches: sum(rows, "matches"), winRate: ratio(sum(rows, "wins"), sum(rows, "matches")) };
      }),
      players: scores.map((r) => {
        const accountId = numField(r.account_id);
        const p = names.get(accountId);
        return { accountId, name: text(p?.personaname) ?? `Conta ${accountId}`, avatarUrl: text(p?.avatarmedium), matches: numField(r.matches) };
      }),
    };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : "Não consegui buscar os números dessa build agora." };
  }
}
