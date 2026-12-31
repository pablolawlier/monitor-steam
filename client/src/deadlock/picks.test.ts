import { expect, test } from "vitest";
import type { PlayerMatch } from "../../../shared/deadlock";
import { pickHeroes, type MetaRow } from "./picks";

const NOW = 1_800_000_000;
const DAY = 86400;
let id = 0;
/** `n` partidas com o herói, `wins` delas vencidas, há `days` dias. */
const play = (heroId: number, n: number, wins: number, days = 5, extra: Partial<PlayerMatch> = {}): PlayerMatch[] =>
  Array.from({ length: n }, (_, i) => ({
    id: ++id, t: NOW - days * DAY, heroId, mode: "normal", won: i < wins, k: 5, d: 4, a: 5, souls: 30000,
    lastHits: 100, denies: 1, durationS: 1800, badge: null, delta: null, ...extra,
  }));
const hero = (heroId: number, winRate: number, matches = 100_000): MetaRow => ({ heroId, matches, wins: matches * winRate });
const ids = (list: { heroId: number }[]) => list.map((p) => p.heroId);

test("proven heroes first, weak ones to avoid, and few matches never count as yours", () => {
  const meta = [hero(1, 0.5), hero(2, 0.5), hero(3, 0.5), hero(4, 0.5)];
  const { play: best, avoid, tryOut } = pickHeroes([...play(1, 40, 28), ...play(2, 40, 18), ...play(3, 40, 10), ...play(4, 3, 3)], meta, NOW);
  expect(ids(best)).toEqual([1]);
  expect(ids(avoid)[0]).toBe(3);
  expect(ids([...best, ...avoid, ...tryOut])).not.toContain(4);
});

test("a small lucky streak loses to a long good record", () => {
  const meta = [hero(1, 0.5), hero(2, 0.5), hero(3, 0.5)];
  const { play: best } = pickHeroes([...play(1, 10, 7), ...play(2, 100, 65), ...play(3, 40, 15)], meta, NOW);
  expect(ids(best)[0]).toBe(2);
});

test("the hero's strength at the rank breaks equal records", () => {
  const { play: best } = pickHeroes([...play(1, 20, 11), ...play(2, 20, 11), ...play(3, 20, 6)], [hero(1, 0.46), hero(2, 0.55), hero(3, 0.5)], NOW);
  expect(ids(best)[0]).toBe(2);
});

test("old matches fade, and Street Brawl stays out", () => {
  const meta = [hero(1, 0.5), hero(2, 0.5), hero(3, 0.5)];
  const old = pickHeroes([...play(1, 40, 36, 300), ...play(1, 10, 5), ...play(2, 40, 26), ...play(3, 20, 8)], meta, NOW);
  expect(ids(old.play)[0]).toBe(2);
  expect(old.play.concat(old.avoid).find((p) => p.heroId === 1)?.matches ?? 10).toBe(10);
  expect(pickHeroes(play(1, 40, 40, 5, { mode: "brawl" }), meta, NOW).play).toEqual([]);
});

test("try-out list: strong at the rank with a real sample", () => {
  const { tryOut, average } = pickHeroes([], [hero(1, 0.55), hero(2, 0.52), hero(3, 0.49), hero(4, 0.9, 10)], NOW);
  expect(ids(tryOut)).toEqual([1, 2]);
  expect(average).toBe(0.5);
});

test("with one or two heroes there is nothing to avoid", () => {
  const { play: best, avoid } = pickHeroes([...play(1, 30, 18), ...play(2, 30, 10)], [hero(1, 0.5), hero(2, 0.5)], NOW);
  expect(ids(best)).toEqual([1, 2]);
  expect(avoid).toEqual([]);
});
