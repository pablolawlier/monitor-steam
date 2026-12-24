import { expect, test } from "vitest";
import type { PlayerMatch } from "../../../shared/deadlock";
import {
  bestStreak, byHero, byWeek, compareToRuler, filterMatches, hoursPerDay, percentileOf, rankPercentile,
  rankPosition, summarize, winRateRange,
} from "./playerStats";

const WEEK = 7 * 86400;
const m = (over: Partial<PlayerMatch>): PlayerMatch => ({
  id: 1, t: 0, heroId: 1, mode: "normal", won: true, k: 5, d: 2, a: 5, souls: 30000, lastHits: 100,
  denies: 0, durationS: 1800, badge: null, delta: null, ...over,
});

test("mode filter never mixes Street Brawl with the rest", () => {
  const list = [m({ mode: "normal" }), m({ mode: "ranked" }), m({ mode: "brawl" })];
  expect(filterMatches(list, 0, "todas")).toHaveLength(2);
  expect(filterMatches(list, 0, "ranked")).toHaveLength(1);
  expect(filterMatches(list, 0, "brawl")).toHaveLength(1);
});

test("summary uses totals, not averages of averages", () => {
  const s = summarize([m({}), m({ won: false, souls: 60000, durationS: 3600, d: 0 })]);
  expect(s).toMatchObject({ matches: 2, wins: 1, winRate: 0.5, soulsPerMin: 1000, kda: 10, deaths: 1, hours: 1.5 });
  expect(summarize([])).toMatchObject({ winRate: 0, soulsPerMin: 0, deaths: 0 });
});

test("small samples get a wide range", () => {
  const [low, high] = winRateRange(2, 2);
  expect(low).toBeCloseTo(0.342, 2);
  expect(high).toBe(1);
  const [l, h] = winRateRange(500, 1000);
  expect(h - l).toBeLessThan(0.07);
});

test("weeks without matches stay in the series", () => {
  const now = 10 * WEEK;
  const { buckets, weeks } = byWeek([m({ t: now - 10 }), m({ t: now - 2 * WEEK - 10 })], now);
  expect(weeks).toBe(1);
  expect(buckets.map((b) => b.matches)).toEqual([1, 0, 1]);
  expect(byWeek([m({ t: 0 })], 60 * WEEK).weeks).toBe(4);
});

test("rank position and percentile", () => {
  expect(rankPosition(11)).toBe(0);
  expect(rankPosition(16)).toBe(5);
  expect(rankPosition(21)).toBe(6);
  expect(rankPercentile([{ badge: 11, players: 30 }, { badge: 12, players: 70 }], 12)).toBeCloseTo(0.3);
  expect(rankPercentile([], 12)).toBeNull();
});

test("percentiles interpolate, and fewer deaths score higher", () => {
  const ruler: [number, number][] = [[1, 0], [50, 10], [99, 20]];
  expect(percentileOf(ruler, 5)).toBeCloseTo(25.5);
  expect(percentileOf(ruler, 99)).toBe(99);
  const [deaths] = compareToRuler([m({ d: 0 })], { deaths: ruler });
  expect(deaths?.score).toBe(99);
});

test("hero lines and streaks", () => {
  const list = [m({ won: true }), m({ won: true, heroId: 2 }), m({ won: false }), m({ won: true })];
  expect(byHero(list).map((h) => [h.heroId, h.matches])).toEqual([[1, 3], [2, 1]]);
  expect(bestStreak(list)).toBe(2);
});

test("a missing day is unknown, not zero hours", () => {
  const days = hoursPerDay(
    [{ day: "2026-12-20", totalMinutes: 100 }, { day: "2026-12-21", totalMinutes: 160 }, { day: "2026-12-23", totalMinutes: 300 }],
    4, "2026-12-23",
  );
  expect(days.map((d) => d.minutes)).toEqual([null, 60, null, null]);
});
