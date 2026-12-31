import { expect, test } from "vitest";
import { lastClosedWeek, weeklySummary, type WeeklyInput } from "../server/weekly.js";
import type { PlayerMatch } from "../shared/deadlock.js";

let id = 0;
/** `when` no horário de Brasília. */
const play = (when: string, extra: Partial<PlayerMatch> = {}): PlayerMatch => ({
  id: ++id, t: Date.parse(`${when}:00-03:00`) / 1000, heroId: 1, mode: "normal", won: true,
  k: 5, d: 4, a: 5, souls: 30000, lastHits: 100, denies: 1, durationS: 1800, badge: null, delta: null, ...extra,
});
const summary = (matches: PlayerMatch[], extra: Partial<WeeklyInput> = {}) =>
  weeklySummary({
    week: "2026-12-21", name: "Teste", matches, badge: null, goals: [],
    heroName: (h) => `H${h}`, rankName: (b) => `R${b}`, ...extra,
  });

test("the week closes at midnight on Monday, in Brasília", () => {
  expect(lastClosedWeek(new Date("2026-12-28T02:59:00Z"))).toBe("2026-12-14"); // domingo, 23h59
  expect(lastClosedWeek(new Date("2026-12-28T03:00:00Z"))).toBe("2026-12-21");
  expect(lastClosedWeek(new Date("2026-12-29T01:00:00Z"))).toBe("2026-12-21"); // coleta de segunda, 22h
  expect(lastClosedWeek(new Date("2027-01-03T12:00:00Z"))).toBe("2026-12-21");
});

test("only that week's matches count, without Street Brawl", () => {
  const text = summary([
    play("2026-12-20T23:59"), play("2026-12-21T00:00"), play("2026-12-27T23:59", { won: false, heroId: 2 }),
    play("2026-12-28T00:00"), play("2026-12-22T10:00", { mode: "brawl" }),
  ]);
  expect(text).toContain("(21/12 a 27/12)");
  expect(text).toContain("2 partidas, 1 vitória (50%)");
  expect(text).toContain("H1 (1 de 1), H2 (0 de 1)");
  expect(text).not.toMatch(/semana anterior|Rank|Metas/);
  expect(summary([play("2026-12-22T10:00", { mode: "brawl" })])).toBeNull();
});

test("the previous week shows up only with enough matches", () => {
  const before = [14, 15, 16].map((d) => play(`2026-12-${d}T20:00`, { won: d > 14 }));
  expect(summary([play("2026-12-21T20:00"), ...before])).toContain("Na semana anterior: 66,7% em 3");
});

test("rank goes from the first ranked match to the end of the week", () => {
  const ranked = (when: string, badge: number) => play(when, { mode: "ranked", badge });
  const week = [ranked("2026-12-24T20:00", 93), ranked("2026-12-22T20:00", 91)];
  expect(summary(week, { badge: 94 })).toContain("R91 → **R94**");
  expect(summary([...week, ranked("2026-12-28T20:00", 92)], { badge: 96 })).toContain("R91 → **R92**");
  expect(summary([...week], { badge: 91 })).toContain("R91, igual");
  expect(summary(week)).not.toContain("Rank");
  expect(summary([play("2026-12-22T20:00"), ranked("2026-12-28T20:00", 92)], { badge: 96 })).not.toContain("Rank");
});

test("goals: met, missed and too few matches", () => {
  const text = summary([21, 22, 23].map((d) => play(`2026-12-${d}T20:00`)), {
    goals: [
      { metric: "deaths", target: 4, heroId: null },
      { metric: "kda", target: 3, heroId: 1 },
      { metric: "winRate", target: 0.5, heroId: 2 },
    ],
  });
  expect(text).toContain("No máximo 4 mortes por partida: **cumprida**, 4");
  expect(text).toContain("KDA de pelo menos 3 com H1: não cumprida, 2,50");
  expect(text).toContain("com H2: poucas partidas para contar (0)");
});
