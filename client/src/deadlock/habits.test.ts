import { expect, test } from "vitest";
import type { PlayerMatch } from "../../../shared/deadlock";
import { findings, habitGroups, inSessions } from "./habits";

const HOUR = 3600;
let nextId = 1;
const m = (over: Partial<PlayerMatch>): PlayerMatch => ({
  id: nextId++, t: 0, heroId: 1, mode: "normal", won: true, k: 5, d: 2, a: 5, souls: 30000, lastHits: 100,
  denies: 0, durationS: 1800, badge: null, delta: null, ...over,
});
const row = (groups: ReturnType<typeof habitGroups>, id: string) =>
  groups.flatMap((g) => g.rows).find((r) => r.id === id);

test("a break is counted from the end of the previous match", () => {
  const list = [
    m({ t: 0, won: false }),
    m({ t: 1800 + HOUR, won: false }),
    m({ t: 1800 + HOUR + 1900 }),
    m({ t: 1800 + HOUR + 1900 + 1800 + HOUR + 1, won: false }),
  ];
  // A API devolve da mais recente para a mais antiga.
  expect(inSessions([...list].reverse()).map((p) => [p.position, p.losses])).toEqual([[1, 0], [2, 1], [3, 2], [1, 0]]);
});

test("a filtered-out match still counts for the session order", () => {
  const brawl = m({ t: 0, won: false, mode: "brawl" });
  const normal = m({ t: 2000 });
  const groups = habitGroups([normal, brawl], [normal]);
  expect(row(groups, "p1")?.matches).toBe(0);
  expect(row(groups, "p2")).toMatchObject({ matches: 1, wins: 1 });
  expect(row(groups, "loss1")?.matches).toBe(1);
});

test("hours and weekdays use the device clock, and every match lands once", () => {
  const at = (day: number, h: number) => new Date(2026, 11, day, h).getTime() / 1000;
  const list = [m({ t: at(20, 23) }), m({ t: at(21, 0) }), m({ t: at(21, 6) }), m({ t: at(21, 12) })];
  const groups = habitGroups(list, list);
  expect(["h0", "h6", "h12", "h18", "d0", "d1"].map((id) => row(groups, id)?.matches)).toEqual([1, 1, 1, 1, 1, 3]);
  for (const g of groups.slice(1)) expect(g.rows.reduce((n, r) => n + r.matches, 0)).toBe(4);
});

test("large differences are findings, borderline ones only hints", () => {
  const group = (matches: number, wins: number) => [
    { title: "", note: "", rows: [{ id: "x", label: "", phrase: "", matches, wins }] },
  ];
  expect(findings(group(100, 30), { matches: 300, wins: 150 })[0]).toMatchObject({ winRate: 0.3, others: 0.6, sure: true });
  expect(findings(group(52, 15), { matches: 306, wins: 143 })[0]).toMatchObject({ sure: false });
  expect(findings(group(100, 47), { matches: 300, wins: 150 })).toEqual([]);
  expect(findings(group(10, 0), { matches: 300, wins: 150 })).toEqual([]);
  expect(findings(group(300, 150), { matches: 300, wins: 150 })).toEqual([]);
  expect(findings(group(0, 0), { matches: 0, wins: 0 })).toEqual([]);
});
