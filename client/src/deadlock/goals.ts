// Contas das metas semanais. Sem rede e sem React: testado em goals.test.ts.

import type { Goal, GoalMetric, PlayerMatch } from "../../../shared/deadlock";
import { MIN_MATCHES, checkGoal, goalMatches, summarize } from "../../../shared/stats";

export { GOAL_METRICS, MIN_MATCHES, goalTitle, targetText } from "../../../shared/stats";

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

/** Últimas semanas, da mais antiga para a atual. */
export function goalWeeks(all: PlayerMatch[], goal: Goal, now: number, weeks = 8): GoalWeek[] {
  const matches = goalMatches(all, goal.heroId);
  return Array.from({ length: weeks }, (_, i) => {
    const start = monday(now, weeks - 1 - i);
    const end = monday(now, weeks - 2 - i);
    return { start, ...checkGoal(matches.filter((m) => m.t >= start && m.t < end), goal) };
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
  const recent = summarize(goalMatches(all, heroId).filter((m) => m.t >= now - 28 * 86400));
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
