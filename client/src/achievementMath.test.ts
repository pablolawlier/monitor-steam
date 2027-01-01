import { expect, test } from "vitest";
import { closestGames, difficulty, gamesToRead, rankAlmostDone, type GameProgress } from "./achievementMath";
import type { DashboardGame, HubGame } from "./api";

const NOW = 1_800_000_000_000;
const game = (appid: number, over: Partial<DashboardGame> = {}): DashboardGame => ({
  appid, name: `J${appid}`, playtimeForever: 60, playtime2weeks: 0, rtimeLastPlayed: 1_700_000_000, capsuleUrl: null, ...over,
} as DashboardGame);
const known = (unlocked: number, total: number, over: Partial<GameProgress> = {}): GameProgress => ({
  unlocked, total, playtime: 60, at: NOW - 1000, ...over,
});
/** Jogo com 10 abertas e estas faltando (% global). */
const details = (appid: number, ...missing: (number | null)[]): HubGame => ({
  appid, name: `J${appid}`, unlocked: 10, total: 10 + missing.length, error: null,
  achievements: [...Array<number>(10).fill(50).map((pct) => ({ pct, achieved: true })), ...missing.map((pct) => ({ pct, achieved: false }))].map((a, i) => ({
    apiname: `a${i}`, displayName: `A${i}`, description: null, iconUrl: null, iconGrayUrl: null,
    achieved: a.achieved, unlockTime: null, globalPct: a.pct,
  })),
});

test("reads only new, replayed or stale games, never unplayed ones", () => {
  const games = [
    game(1), game(2), game(3, { playtimeForever: 90 }), game(4, { rtimeLastPlayed: NOW / 1000 }), game(5), game(6, { playtimeForever: 0 }), game(7),
  ];
  const map = { 1: known(1, 2), 3: known(1, 2), 4: known(1, 2), 5: known(1, 2, { at: NOW - 40 * 86400_000 }), 7: known(0, 0) };
  expect(gamesToRead(games, map, NOW).map((g) => g.appid)).toEqual([2, 3, 4, 5]);
});

test("closest games: not finished, not far, at least half done", () => {
  const map = { 1: known(28, 30), 2: known(30, 30), 3: known(1, 3), 4: known(80, 100), 5: known(0, 0), 6: known(19, 20), 7: known(49, 50) };
  expect(closestGames([1, 2, 3, 4, 5, 6, 7, 8].map((id) => game(id)), map)).toEqual([7, 6, 1]);
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, known(9, 10)]));
  expect(closestGames(Array.from({ length: 30 }, (_, i) => game(i + 1)), many)).toHaveLength(20);
});

test("three common ones beat a single very rare one, and unknown goes last", () => {
  const ranked = rankAlmostDone([details(1, 0.3), details(2, 40, 60, 50), details(3, null), details(4), { ...details(5, 90), error: "x" }]);
  expect(ranked.map((g) => g.appid)).toEqual([2, 1, 3]);
  expect(ranked[0]?.missing.map((a) => a.globalPct)).toEqual([60, 50, 40]);
  expect(ranked.map((g) => difficulty(g.hardest))).toEqual(["fácil", "muito rara", "sem medida"]);
});
