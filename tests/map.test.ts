import { expect, test } from "vitest";
import { clusterCrates, planRoute, type Vec } from "../server/deadlock/farm.js";
import { buildMap } from "../server/deadlock/map.js";

const RAW = {
  radius: 1000,
  images: { plain: "https://x/map.png" },
  objective_positions: {
    team0_tier1_1: { left_relative: 0.45, top_relative: 0.55 },
    team1_tier1_1: { left_relative: 0.45, top_relative: 0.35 },
    team0_core: { left_relative: 0.3, top_relative: 0.9 },
  },
  zipline_paths: [{ origin: [0, -1000, 0], color: "#F1CC30", P0_points: [[0, 0, 0], [0, 2000, 0]] }],
  neutral_camps: [{ kind: "weak", position: [100, -500, 0] }, { kind: "???", position: [0, 0, 0] }],
  entities: { crates: [{ position: [0, -300, 0] }, { position: [0, 300, 0] }], shops: [{ kind: "lane", team: 1, position: [500, 0, 0] }] },
};

test("positions use the game's own scale, with y pointing up", () => {
  const map = buildMap(RAW, [], {});
  expect(map.lanes[0]).toMatchObject({ name: "York", points: [[0.5, 1], [0.5, 0]] });
  expect(map.points.guardian).toContainEqual({ x: 0.5, y: 0.6, team: 0 });
  expect(map.points.campWeak).toEqual([{ x: 0.55, y: 0.75 }]);
  expect(map.points.shop).toEqual([{ x: 0.75, y: 0.5, team: 1 }]);
  // Without the extra files the map still opens, just with no numbers.
  expect(map).toMatchObject({ available: true, timers: {}, crateSouls: null, bounties: null });
  expect(() => buildMap({}, [], {})).toThrow();
});

test("a farm route stays on its own side, within the limit, and repeats nothing", () => {
  const crates: Vec[] = Array.from({ length: 60 }, (_, i) => [(i % 10) * 900 - 4500, Math.floor(i / 10) * 1500 - 4000, 0]);
  const route = planRoute({
    team: 0, lane: "York", kind: "crates", start: [0, -1000, 0], crates, heavy: [[300, -1200, 0]],
    camps: [{ pos: [0, -1500, 0], kind: "vault" }],
    toPoint: (p) => ({ x: p[0], y: p[1] }),
  });
  expect(route.stops.length).toBeGreaterThan(2);
  expect(route.stops.every((s) => s.y <= 0 && s.camp === null)).toBe(true);
  expect(new Set(route.stops.map((s) => `${s.x},${s.y}`)).size).toBe(route.stops.length);
  expect(route.meters).toBeLessThanOrEqual(260);
  expect(route.stops.some((s) => s.heavy === 1)).toBe(true);
});

test("crates on different floors are different stops", () => {
  expect(clusterCrates([[0, 0, 0], [100, 0, 0], [0, 0, 600]], []).map((n) => n.crates)).toEqual([2, 1]);
});
