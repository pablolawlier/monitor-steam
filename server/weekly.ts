// Resumo semanal do Deadlock para o Discord. Sem rede: a coleta diária busca
// as partidas (api/cron.ts) e aqui só se monta o texto.

import type { Goal, PlayerMatch } from "../shared/deadlock.js";
import {
  GOAL_METRICS, MIN_MATCHES, byHero, checkGoal, count, decimal, formatKda, goalMatches, goalTitle, pct, summarize,
} from "../shared/stats.js";
import { saoPauloDay } from "./history.js";

const DAY_S = 24 * 60 * 60;

const shiftDay = (day: string, by: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY_S * 1000).toISOString().slice(0, 10);

/** Segunda-feira ("AAAA-MM-DD", em Brasília) da última semana que já acabou. */
export function lastClosedWeek(now = new Date()): string {
  const today = saoPauloDay(now);
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDay(today, -sinceMonday - 7);
}

const dayMonth = (day: string): string => day.slice(5).split("-").reverse().join("/");
const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`;

export interface WeeklyInput {
  /** Segunda-feira da semana resumida. */
  week: string;
  name: string;
  /** Todas as partidas conhecidas, em qualquer ordem. */
  matches: PlayerMatch[];
  /** Rank de agora, ou null se não deu para saber. */
  badge: number | null;
  goals: Goal[];
  heroName: (heroId: number) => string;
  rankName: (badge: number) => string;
}

/** Texto do resumo, ou null se não houve partida normal ou ranqueada. */
export function weeklySummary({ week, name, matches: all, badge, goals, heroName, rankName }: WeeklyInput): string | null {
  // Brasília está em UTC-3 o ano todo desde 2019.
  const start = Date.parse(`${week}T00:00:00-03:00`) / 1000;
  const end = start + 7 * DAY_S;
  const matches = goalMatches(all, null);
  const mine = matches.filter((m) => m.t >= start && m.t < end);
  if (mine.length === 0) return null;

  const total = summarize(mine);
  const before = summarize(matches.filter((m) => m.t >= start - 7 * DAY_S && m.t < start));
  const lines = [
    `**Semana no Deadlock: ${name}** (${dayMonth(week)} a ${dayMonth(shiftDay(week, 6))})`,
    `${plural(total.matches, "partida", "partidas")}, ${plural(total.wins, "vitória", "vitórias")} (${pct(total.winRate)})` +
      (before.matches >= MIN_MATCHES ? `. Na semana anterior: ${pct(before.winRate)} em ${count(before.matches)}` : ""),
    `KDA ${formatKda(total.kda)} · ${decimal(total.deaths)} mortes por partida · ${count(total.soulsPerMin)} almas por minuto · ${decimal(total.hours)}h em partida`,
    `Heróis: ${byHero(mine).slice(0, 3).map((h) => `${heroName(h.heroId)} (${h.wins} de ${h.matches})`).join(", ")}`,
  ];

  // Cada ranqueada traz o rank de entrada; o do fim da semana é o de entrada
  // da ranqueada seguinte ou, se não houve outra, o de agora.
  const ranked = matches.filter((m) => m.badge !== null && m.t >= start).sort((a, b) => a.t - b.t);
  const from = ranked[0] && ranked[0].t < end ? ranked[0].badge : null;
  const to = ranked.find((m) => m.t >= end)?.badge ?? badge;
  if (from && to) {
    lines.push(from === to ? `Rank: ${rankName(to)}, igual ao começo da semana` : `Rank: ${rankName(from)} → **${rankName(to)}**`);
  }

  if (goals.length > 0) {
    lines.push("Metas:");
    for (const goal of goals) {
      const { matches: played, value, hit } = checkGoal(goalMatches(mine, goal.heroId), goal);
      const result =
        hit === null || value === null
          ? `poucas partidas para contar (${played})`
          : `${hit ? "**cumprida**" : "não cumprida"}, ${GOAL_METRICS[goal.metric].format(value)}`;
      lines.push(`- ${goalTitle(goal)}${goal.heroId === null ? "" : ` com ${heroName(goal.heroId)}`}: ${result}`);
    }
  }
  return lines.join("\n");
}
