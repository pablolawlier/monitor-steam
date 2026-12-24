// Contas sobre o histórico do jogador. Sem rede e sem React: testado em
// playerStats.test.ts.

import type { BenchmarkMetric, PlayerMatch } from "../../../shared/deadlock";

export type ModeFilter = "todas" | "ranked" | "brawl";

export function filterMatches(matches: PlayerMatch[], since: number, mode: ModeFilter): PlayerMatch[] {
  return matches.filter(
    (m) =>
      m.t >= since &&
      (mode === "brawl" ? m.mode === "brawl" : mode === "ranked" ? m.mode === "ranked" : m.mode !== "brawl"),
  );
}

export interface Summary {
  matches: number;
  wins: number;
  winRate: number;
  kda: number;
  soulsPerMin: number;
  deaths: number;
  hours: number;
}

export function summarize(matches: PlayerMatch[]): Summary {
  const sum = (fn: (m: PlayerMatch) => number) => matches.reduce((total, m) => total + fn(m), 0);
  const n = matches.length;
  const seconds = sum((m) => m.durationS);
  const wins = sum((m) => (m.won ? 1 : 0));
  return {
    matches: n,
    wins,
    winRate: n > 0 ? wins / n : 0,
    kda: sum((m) => m.k + m.a) / Math.max(sum((m) => m.d), 1),
    soulsPerMin: seconds > 0 ? sum((m) => m.souls) / (seconds / 60) : 0,
    deaths: n > 0 ? sum((m) => m.d) / n : 0,
    hours: seconds / 3600,
  };
}

/** Intervalo de Wilson (95%): onde o win rate "de verdade" deve estar. */
export function winRateRange(wins: number, matches: number): [number, number] {
  if (matches === 0) return [0, 1];
  const z = 1.96;
  const p = wins / matches;
  const base = 1 + (z * z) / matches;
  const center = p + (z * z) / (2 * matches);
  const spread = z * Math.sqrt((p * (1 - p)) / matches + (z * z) / (4 * matches * matches));
  return [Math.max(0, (center - spread) / base), Math.min(1, (center + spread) / base)];
}

const WEEK = 7 * 24 * 60 * 60;

export interface Bucket extends Summary {
  start: number;
}

/** Semanas corridas até agora, mais antiga primeiro; semanas sem jogo entram
 *  com 0 partidas. Históricos longos viram blocos de 4 semanas. */
export function byWeek(matches: PlayerMatch[], now: number): { buckets: Bucket[]; weeks: number } {
  if (matches.length === 0) return { buckets: [], weeks: 1 };
  const first = Math.min(...matches.map((m) => m.t));
  const weeks = (now - first) / WEEK > 26 ? 4 : 1;
  const size = weeks * WEEK;
  const count = Math.floor((now - first) / size) + 1;
  const groups: PlayerMatch[][] = Array.from({ length: count }, () => []);
  for (const m of matches) groups[count - 1 - Math.min(count - 1, Math.max(0, Math.floor((now - m.t) / size)))]?.push(m);
  return {
    weeks,
    buckets: groups.map((group, i) => ({ start: now - (count - i) * size, ...summarize(group) })),
  };
}

/** Posição contínua do rank: Initiate 1 = 0, cada subrank soma 1. */
export function rankPosition(badge: number): number {
  return (Math.floor(badge / 10) - 1) * 6 + (badge % 10) - 1;
}

/** Fração de jogadores ranqueados abaixo deste rank. */
export function rankPercentile(distribution: { badge: number; players: number }[], badge: number): number | null {
  const total = distribution.reduce((sum, r) => sum + r.players, 0);
  if (total === 0) return null;
  return distribution.filter((r) => r.badge < badge).reduce((sum, r) => sum + r.players, 0) / total;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] ?? 0 : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Percentil (1–99) de um valor na régua [percentil, valor], interpolado. */
export function percentileOf(ruler: [number, number][], value: number): number {
  const first = ruler[0];
  const last = ruler[ruler.length - 1];
  if (!first || !last) return 50;
  if (value <= first[1]) return first[0];
  for (let i = 1; i < ruler.length; i++) {
    const [p1, v1] = ruler[i - 1]!;
    const [p2, v2] = ruler[i]!;
    if (value <= v2) return v2 === v1 ? p2 : p1 + ((value - v1) / (v2 - v1)) * (p2 - p1);
  }
  return last[0];
}

const METRICS: Record<BenchmarkMetric, { label: string; of: (m: PlayerMatch) => number; lessIsBetter?: true; advice: string }> = {
  net_worth_per_min: {
    label: "Almas por minuto",
    of: (m) => (m.durationS > 0 ? m.souls / (m.durationS / 60) : 0),
    advice: "Seu farm está abaixo do comum: pega mais tropas e campos neutros entre as lutas.",
  },
  deaths: {
    label: "Mortes",
    of: (m) => m.d,
    lessIsBetter: true,
    advice: "Você morre mais que o comum: recua mais cedo quando estiver sem visão do time inimigo.",
  },
  kills: { label: "Abates", of: (m) => m.k, advice: "Poucos abates para esse herói: procura lutas em que você chega com vantagem." },
  assists: { label: "Assistências", of: (m) => m.a, advice: "Poucas assistências: tenta chegar mais nas lutas do time." },
  last_hits: { label: "Last hits", of: (m) => m.lastHits, advice: "Poucos last hits: vale treinar a fase de lane." },
  kda: { label: "KDA", of: (m) => (m.k + m.a) / Math.max(m.d, 1), advice: "KDA baixo para esse herói: escolhe melhor as lutas." },
};

export interface Comparison {
  metric: BenchmarkMetric;
  label: string;
  /** Mediana do jogador: a "partida típica". */
  value: number;
  /** Mediana de todas as partidas comparadas. */
  typical: number;
  /** 1–99, já invertido quando menos é melhor: maior é sempre melhor. */
  score: number;
  advice: string;
}

export function compareToRuler(
  matches: PlayerMatch[],
  rulers: Partial<Record<BenchmarkMetric, [number, number][]>>,
): Comparison[] {
  return (Object.keys(METRICS) as BenchmarkMetric[]).flatMap((metric) => {
    const ruler = rulers[metric];
    const def = METRICS[metric];
    if (!ruler || matches.length === 0) return [];
    const value = median(matches.map(def.of));
    const p = percentileOf(ruler, value);
    return [{
      metric,
      label: def.label,
      value,
      typical: ruler.find(([q]) => q === 50)?.[1] ?? 0,
      score: def.lessIsBetter ? 100 - p : p,
      advice: def.advice,
    }];
  });
}

export interface HeroLine extends Summary {
  heroId: number;
}

export function byHero(matches: PlayerMatch[]): HeroLine[] {
  const groups = new Map<number, PlayerMatch[]>();
  for (const m of matches) groups.set(m.heroId, [...(groups.get(m.heroId) ?? []), m]);
  return [...groups]
    .map(([heroId, list]) => ({ heroId, ...summarize(list) }))
    .sort((a, b) => b.matches - a.matches);
}

/** Maior sequência de vitórias. `matches` vem do mais recente ao mais antigo. */
export function bestStreak(matches: PlayerMatch[]): number {
  let best = 0;
  let run = 0;
  for (const m of matches) {
    run = m.won ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** Horas jogadas por dia, da diferença entre os totais de dias seguidos.
 *  Sem o retrato do dia anterior não dá para saber: fica null. */
export function hoursPerDay(
  snapshots: { day: string; totalMinutes: number }[],
  days: number,
  today: string,
): { day: string; minutes: number | null }[] {
  const byDay = new Map(snapshots.map((s) => [s.day, s.totalMinutes]));
  const shift = (day: string, by: number): string =>
    new Date(Date.parse(`${day}T00:00:00Z`) + by * 86400000).toISOString().slice(0, 10);
  return Array.from({ length: days }, (_, i) => {
    const day = shift(today, i - days + 1);
    const now = byDay.get(day);
    const before = byDay.get(shift(day, -1));
    // Mais de 24h num dia não é jogo: é biblioteca que ficou visível.
    const minutes = now === undefined || before === undefined ? null : Math.max(0, now - before);
    return { day, minutes: minutes !== null && minutes > 1440 ? null : minutes };
  });
}
