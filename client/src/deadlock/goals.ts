// Contas das metas semanais. Sem rede e sem React: testado em goals.test.ts.

import type { Goal, GoalMetric, PlayerMatch } from "../../../shared/deadlock";
import { formatKda } from "../format";
import { count, decimal, pct } from "./numbers";
import { summarize, type Summary } from "./playerStats";

/** Com menos partidas que isso, a semana não conta: uma partida decide tudo. */
export const MIN_MATCHES = 3;

interface MetricDef {
  label: string;
  /** Alvo por extenso, a partir do número já formatado. */
  title: (target: string) => string;
  format: (value: number) => string;
  lessIsBetter?: true;
}

export const GOAL_METRICS: Record<GoalMetric, MetricDef> = {
  deaths: { label: "Mortes por partida", title: (n) => `No máximo ${n} mortes por partida`, format: decimal, lessIsBetter: true },
  winRate: { label: "Taxa de vitória", title: (n) => `Vencer pelo menos ${n} das partidas`, format: pct },
  kda: { label: "KDA", title: (n) => `KDA de pelo menos ${n}`, format: formatKda },
  soulsPerMin: { label: "Almas por minuto", title: (n) => `Pelo menos ${n} almas por minuto`, format: count },
};

export function goalTitle({ metric, target }: Goal): string {
  const text = metric === "soulsPerMin" ? count(target) : targetText(metric, target);
  return GOAL_METRICS[metric].title(metric === "winRate" ? `${text}%` : text);
}

export const goalKey = (goal: Pick<Goal, "metric" | "heroId">): string => `${goal.metric}:${goal.heroId}`;

export interface GoalWeek {
  /** Segunda-feira, 0h no horário do aparelho (unix). */
  start: number;
  matches: number;
  /** null quando não houve partida. */
  value: number | null;
  /** null = poucas partidas, não conta. */
  hit: boolean | null;
}

/** Segunda-feira de `back` semanas atrás. Pelo calendário, e não somando 7
 *  dias em segundos, para o horário de verão não deslocar a semana. */
function monday(now: number, back: number): number {
  const d = new Date(now * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) - back * 7).getTime() / 1000;
}

const matchesOf = (matches: PlayerMatch[], heroId: number | null): PlayerMatch[] =>
  matches.filter((m) => m.mode !== "brawl" && (heroId === null || m.heroId === heroId));

/** Últimas semanas, da mais antiga para a atual. */
export function goalWeeks(all: PlayerMatch[], goal: Goal, now: number, weeks = 8): GoalWeek[] {
  const matches = matchesOf(all, goal.heroId);
  const { format, lessIsBetter } = GOAL_METRICS[goal.metric];
  return Array.from({ length: weeks }, (_, i) => {
    const start = monday(now, weeks - 1 - i);
    const end = monday(now, weeks - 2 - i);
    const summary: Summary = summarize(matches.filter((m) => m.t >= start && m.t < end));
    const value = summary.matches > 0 ? summary[goal.metric] : null;
    // Compara o que aparece na tela: "5" mostrado com alvo 5 conta como cumprido.
    const same = value !== null && format(value) === format(goal.target);
    const hit = value === null || summary.matches < MIN_MATCHES ? null : same || (lessIsBetter ? value < goal.target : value > goal.target);
    return { start, matches: summary.matches, value, hit };
  });
}

/** Semanas seguidas cumpridas até agora. Semana sem partidas suficientes não
 *  quebra a sequência; a atual só entra quando está cumprida. */
export function goalStreak(weeks: GoalWeek[]): number {
  let streak = 0;
  for (let i = weeks.length - 1; i >= 0; i--) {
    const { hit } = weeks[i]!;
    if (hit) streak++;
    else if (hit === false && i < weeks.length - 1) break;
  }
  return streak;
}

/** Média das últimas 4 semanas, para a pessoa saber de onde parte. */
export function recentAverage(all: PlayerMatch[], metric: GoalMetric, heroId: number | null, now: number): number | null {
  const recent = summarize(matchesOf(all, heroId).filter((m) => m.t >= now - 28 * 86400));
  return recent.matches >= MIN_MATCHES ? recent[metric] : null;
}

/** Um passo alcançável além da média: cerca de 10%, em número redondo. */
export function suggestTarget(metric: GoalMetric, average: number): number {
  switch (metric) {
    case "deaths": return Math.max(1, Math.round(average * 0.9 * 2) / 2);
    case "winRate": return Math.min(0.9, Math.round((average + 0.03) * 100) / 100);
    case "kda": return Math.round(average * 1.1 * 10) / 10;
    case "soulsPerMin": return Math.round((average * 1.05) / 10) * 10;
  }
}

/** "5,5", "55%" ou "1.300" digitado → número do alvo; null se não der. */
export function parseTarget(metric: GoalMetric, text: string): number | null {
  let clean = text.trim().replace(/%$/, "").trim();
  // Ponto seguido de 3 algarismos é separador de milhar ("1.300").
  clean = metric === "soulsPerMin" ? clean.replace(/\.(?=\d{3}(\D|$))/g, "") : clean;
  if (!/^\d+([.,]\d+)?$/.test(clean)) return null;
  const n = Number(clean.replace(",", "."));
  const [min, max] = { deaths: [0.1, 50], winRate: [1, 100], kda: [0.1, 100], soulsPerMin: [1, 10000] }[metric] as [number, number];
  if (n < min || n > max) return null;
  return metric === "winRate" ? n / 100 : n;
}

/** Número do alvo como se digita no campo. */
export const targetText = (metric: GoalMetric, target: number): string =>
  String(Math.round((metric === "winRate" ? target * 100 : target) * 100) / 100).replace(".", ",");
