// Contas e formatos usados dos dois lados: as telas do Deadlock e o resumo
// semanal do Discord (server/weekly.ts) têm de mostrar os mesmos números.

import type { Goal, GoalMetric, PlayerMatch } from "./deadlock.js";

export const count = (value: number): string => Math.round(value).toLocaleString("pt-BR");
export const decimal = (value: number): string => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const pct = (value: number): string => `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

/** 3.03 -> "3,03" */
export function formatKda(kda: number): string {
  return kda.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

/** Número do alvo como se digita no campo. */
export const targetText = (metric: GoalMetric, target: number): string =>
  String(Math.round((metric === "winRate" ? target * 100 : target) * 100) / 100).replace(".", ",");

/** Partidas que contam para uma meta. */
export const goalMatches = (matches: PlayerMatch[], heroId: number | null): PlayerMatch[] =>
  matches.filter((m) => m.mode !== "brawl" && (heroId === null || m.heroId === heroId));

/** Resultado de uma meta nas partidas de uma semana, já filtradas. */
export function checkGoal(matches: PlayerMatch[], goal: Goal): { matches: number; value: number | null; hit: boolean | null } {
  const { format, lessIsBetter } = GOAL_METRICS[goal.metric];
  const summary = summarize(matches);
  const value = summary.matches > 0 ? summary[goal.metric] : null;
  // Compara o que aparece na tela: "5" mostrado com alvo 5 conta como cumprido.
  const same = value !== null && format(value) === format(goal.target);
  const hit = value === null || summary.matches < MIN_MATCHES ? null : same || (lessIsBetter ? value < goal.target : value > goal.target);
  return { matches: summary.matches, value, hit };
}
