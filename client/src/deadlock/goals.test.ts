import { expect, test } from "vitest";
import type { PlayerMatch } from "../../../shared/deadlock";
import { goalStreak, goalTitle, goalWeeks, parseTarget, recentAverage, suggestTarget } from "./goals";

/** Quarta-feira, 16/12/2026, meio-dia. */
const NOW = new Date(2026, 11, 16, 12).getTime() / 1000;
let id = 0;
const play = (month: number, day: number, extra: Partial<PlayerMatch> = {}): PlayerMatch => ({
  id: ++id, t: new Date(2026, month - 1, day, 20).getTime() / 1000, heroId: 1, mode: "normal", won: true,
  k: 5, d: 4, a: 5, souls: 30000, lastHits: 100, denies: 1, durationS: 1800, badge: null, delta: null, ...extra,
});
const deaths = { metric: "deaths", target: 5, heroId: null } as const;

test("semanas de segunda a domingo; menos de 3 partidas não conta", () => {
  const matches = [
    play(12, 14), play(12, 15), // esta semana: 2
    play(12, 7, { d: 9 }), play(12, 10, { d: 9 }), play(12, 13, { d: 9 }), // domingo ainda é da semana passada
    play(12, 1, { d: 5 }), play(12, 2, { d: 5 }), play(12, 3, { d: 5 }), // exatamente no alvo
  ];
  const weeks = goalWeeks(matches, deaths, NOW, 4);
  expect(weeks.map((w) => [new Date(w.start * 1000).getDay(), w.matches, w.hit])).toEqual([
    [1, 0, null], [1, 3, true], [1, 3, false], [1, 2, null],
  ]);
});

test("Street Brawl e outros heróis ficam de fora", () => {
  const matches = [play(12, 14), play(12, 14, { heroId: 2 }), play(12, 15, { mode: "brawl" })];
  expect(goalWeeks(matches, { ...deaths, heroId: 1 }, NOW, 1)[0]?.matches).toBe(1);
  expect(goalWeeks(matches, deaths, NOW, 1)[0]?.matches).toBe(2);
});

test("nas outras metas, mais é melhor", () => {
  const three = [play(12, 14), play(12, 14), play(12, 15, { won: false })];
  expect(goalWeeks(three, { metric: "winRate", target: 0.6, heroId: null }, NOW, 1)[0]?.hit).toBe(true);
  expect(goalWeeks(three, { metric: "winRate", target: 0.7, heroId: null }, NOW, 1)[0]?.hit).toBe(false);
  expect(goalWeeks(three, { metric: "soulsPerMin", target: 1000, heroId: null }, NOW, 1)[0]?.hit).toBe(true);
});

test("sequência: semana vazia não quebra, a atual fora da meta ainda pode virar", () => {
  const w = (hit: boolean | null) => ({ start: 0, matches: 3, value: 1, hit });
  expect(goalStreak([w(false), w(true), w(null), w(true), w(false)])).toBe(2);
  expect(goalStreak([w(true), w(false), w(true)])).toBe(1);
});

test("número digitado, sugestão e título", () => {
  expect(parseTarget("deaths", "5,5")).toBe(5.5);
  expect(parseTarget("winRate", "55%")).toBe(0.55);
  expect(parseTarget("soulsPerMin", "1.300")).toBe(1300);
  for (const bad of ["", "abc", "-1", "0", "1e9"]) expect(parseTarget("deaths", bad)).toBeNull();
  expect(parseTarget("winRate", "101")).toBeNull();
  expect(suggestTarget("deaths", recentAverage([play(12, 1, { d: 6 }), play(12, 2, { d: 6 }), play(12, 3, { d: 6 })], "deaths", null, NOW)!)).toBe(5.5);
  expect(goalTitle({ metric: "winRate", target: 0.55, heroId: null })).toBe("Vencer pelo menos 55% das partidas");
  expect(goalTitle({ metric: "soulsPerMin", target: 1300, heroId: null })).toBe("Pelo menos 1.300 almas por minuto");
});
