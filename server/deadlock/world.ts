// O jogo como um todo: pulso, tendência dos heróis e a régua de desempenho.

import { loadPeaks, saoPauloDay } from "../history.js";
import { timeoutSignal } from "../http.js";
import { remember } from "../responseCache.js";
import { DAY, deadlockGet, numField, rowsOf } from "./client.js";
import { currentSeason } from "./window.js";
import type { BenchmarkMetric, Concurrent, PulseResponse, TrendsResponse, BenchmarkResponse, RankHeroesResponse } from "../../shared/deadlock.js";

const DEADLOCK_APPID = 1422450;

/** Jogadores simultâneos, da lista oficial dos 100 mais jogados da Steam
 *  (GetNumberOfCurrentPlayers não funciona para o Deadlock). */
export function fetchConcurrent(): Promise<Concurrent> {
  return remember("concurrent", 10 * 60, async () => {
    const res = await fetch(
      "https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/",
      { signal: timeoutSignal(10000) },
    );
    if (!res.ok) throw new Error(`A Steam respondeu com erro ${res.status}.`);
    const json = (await res.json()) as {
      response?: { last_update?: number; ranks?: { appid: number; concurrent_in_game?: number; peak_in_game?: number }[] };
    };
    const row = json.response?.ranks?.find((r) => r.appid === DEADLOCK_APPID);
    if (!row) throw new Error("O Deadlock está fora do top 100 da Steam agora.");
    return {
      current: numField(row.concurrent_in_game),
      peak24h: numField(row.peak_in_game),
      asOf: new Date(numField(json.response?.last_update) * 1000 || Date.now()).toISOString(),
    };
  });
}

export async function handlePulse(): Promise<PulseResponse> {
  const since = Math.floor(Date.now() / 1000 / DAY - 31) * DAY;
  const [concurrent, stats, peaks] = await Promise.all([
    fetchConcurrent().catch(() => null),
    deadlockGet(`/v1/analytics/game-stats?bucket=start_time_day&min_unix_timestamp=${since}`).catch(() => null),
    loadPeaks(),
  ]);
  const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
  const matchesPerDay = rowsOf(stats)
    .map((r) => ({ bucket: numField(r.bucket), matches: numField(r.total_matches) }))
    .filter((r) => r.bucket >= since && r.bucket < today)
    .sort((a, b) => a.bucket - b.bucket)
    .map((r) => ({ day: new Date(r.bucket * 1000).toISOString().slice(0, 10), matches: r.matches }));
  const available = concurrent !== null || matchesPerDay.length > 0;
  return {
    available,
    error: available ? null : "Não consegui medir o movimento do jogo agora.",
    concurrent,
    matchesPerDay,
    peaks: peaks.filter((p) => p.day <= saoPauloDay()).slice(-90),
  };
}

/** Win rate e escolha por semana, só semanas completas da temporada. */
export async function handleTrends(): Promise<TrendsResponse> {
  try {
    const season = await currentSeason();
    const since = Math.max(season.start, Math.floor(Date.now() / 1000) - 10 * 7 * DAY);
    const rows = rowsOf(
      await deadlockGet(`/v1/analytics/hero-stats?bucket=start_time_week&min_unix_timestamp=${since}`),
    );
    const now = Date.now() / 1000;
    const weeks = [...new Set(rows.map((r) => numField(r.bucket)))]
      .filter((w) => w >= since && w + 7 * DAY <= now)
      .sort((a, b) => a - b);
    if (weeks.length === 0) throw new Error("Ainda não há uma semana completa nesta temporada.");
    const byHero = new Map<number, Map<number, Record<string, unknown>>>();
    for (const r of rows) {
      const id = numField(r.hero_id);
      const hero = byHero.get(id) ?? new Map<number, Record<string, unknown>>();
      hero.set(numField(r.bucket), r);
      byHero.set(id, hero);
    }
    return {
      available: true,
      error: null,
      weeks,
      heroes: [...byHero].map(([heroId, perWeek]) => {
        const at = (w: number, fn: (matches: number, r: Record<string, unknown>) => number) => {
          const r = perWeek.get(w);
          const matches = numField(r?.matches);
          return r && matches >= 200 ? fn(matches, r) : null;
        };
        return {
          heroId,
          winRate: weeks.map((w) => at(w, (m, r) => numField(r.wins) / m)),
          // matches_per_bucket conta jogadores-partida; são 12 por partida.
          pickRate: weeks.map((w) =>
            at(w, (m, r) => (numField(r.matches_per_bucket) > 0 ? (m / numField(r.matches_per_bucket)) * 12 : 0)),
          ),
        };
      }),
    };
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : "Não consegui buscar a tendência dos heróis agora.",
      weeks: [],
      heroes: [],
    };
  }
}

const BENCHMARK_METRICS: BenchmarkMetric[] = [
  "net_worth_per_min", "kills", "deaths", "assists", "last_hits", "kda",
];
const PERCENTILES = [1, 5, 10, 25, 50, 75, 90, 95, 99] as const;

/** Partidas normais dos últimos 30 dias, só do rank pedido (null = todos). */
function lastMonthAt(tier: number | null): string {
  const since = Math.floor(Date.now() / 1000 / DAY - 30) * DAY;
  const rank = tier ? `&min_average_badge=${tier * 10 + 1}&max_average_badge=${tier * 10 + 6}` : "";
  return `game_mode=normal&min_unix_timestamp=${since}${rank}`;
}

export async function handleRankHeroes(tier: number | null): Promise<RankHeroesResponse> {
  try {
    const heroes = rowsOf(await deadlockGet(`/v1/analytics/hero-stats?${lastMonthAt(tier)}`))
      .map((r) => ({ heroId: numField(r.hero_id), matches: numField(r.matches), wins: numField(r.wins) }))
      .filter((h) => h.heroId > 0 && h.matches > 0);
    if (heroes.length === 0) throw new Error("Ainda não há partidas suficientes nesse rank.");
    return { available: true, error: null, tier, heroes };
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : "Não consegui buscar os heróis do seu rank agora.",
      tier,
      heroes: [],
    };
  }
}

export async function handleBenchmark(heroId: number, tier: number | null): Promise<BenchmarkResponse> {
  try {
    const raw = (await deadlockGet(
      `/v1/analytics/player-stats/metrics?hero_ids=${heroId}&${lastMonthAt(tier)}`,
    )) as Record<string, Record<string, unknown> | undefined>;
    const metrics: BenchmarkResponse["metrics"] = {};
    for (const name of BENCHMARK_METRICS) {
      const m = raw[name];
      if (!m) continue;
      metrics[name] = PERCENTILES.map((p): [number, number] => [p, numField(m[`percentile${p}`])]);
    }
    if (!metrics.net_worth_per_min?.some(([, v]) => v > 0)) {
      throw new Error("Ainda não há partidas suficientes para comparar esse herói nesse rank.");
    }
    return { available: true, error: null, heroId, tier, metrics };
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : "Não consegui buscar a comparação agora.",
      heroId,
      tier,
      metrics: {},
    };
  }
}
