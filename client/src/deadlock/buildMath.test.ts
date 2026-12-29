import { expect, test } from "vitest";
import type { BuildRow } from "../../../shared/deadlock";
import { gapTicks, soulGaps, keyItems, logTicks, pickBuilds, pp, verdict, type BuildFilter } from "./buildMath";

const build = (buildId: number, extra: Partial<BuildRow> = {}): BuildRow => ({
  buildId, name: `Build ${buildId}`, author: null, language: 0, tags: [], updatedAt: 100, matches: 100, wins: 50, players: 10,
  weeks: [], pickShift: null, generated: false, noted: 0, style: {} as BuildRow["style"], ...extra,
});
const all: BuildFilter = { text: "", tag: null, language: null, minMatches: 0, updatedSince: 0, minPlayers: 0, generated: "todas", minNoted: null };

test("poucas partidas não viram conclusão", () => {
  expect(verdict(0.6, 30, 0.5)).toBe("perto");
  expect(verdict(0.6, 3000, 0.5)).toBe("acima");
  expect(verdict(0.4, 3000, 0.5)).toBe("abaixo");
  expect(pp(-0.012)).toBe("−1,2 p.p.");
  expect(pp(0)).toBe("0,0 p.p.");
});

test("filtros e ordem", () => {
  const list = [build(1, { matches: 50, wins: 40 }), build(2, { author: "Fulano", tags: [7] }), build(3, { language: 22, updatedAt: 900 })];
  const ids = (f: object, sort: Parameters<typeof pickBuilds>[2] = "partidas", up = false) => pickBuilds(list, { ...all, ...f }, sort, up).map((b) => b.buildId);
  expect(ids({}, "vitorias")[0]).toBe(1);
  expect(ids({}, "vitorias", true)[2]).toBe(1);
  expect(ids({ text: " FULANO " })).toEqual([2]);
  expect(ids({ tag: 7 })).toEqual([2]);
  expect(ids({ language: 22 })).toEqual([3]);
  expect(ids({ minMatches: 100, updatedSince: 200 })).toEqual([3]);
});

test("IA, notas, jogadores e ordem por estatística", () => {
  const style = (kda: number) => ({ kda }) as BuildRow["style"];
  const list = [build(1, { generated: true, players: 90, style: style(1) }), build(2, { noted: 0.3, style: style(3) }), build(3, { noted: 0.8, style: style(2) })];
  const ids = (f: object, sort: Parameters<typeof pickBuilds>[2] = "kda") => pickBuilds(list, { ...all, ...f }, sort, false).map((b) => b.buildId);
  expect(ids({})).toEqual([2, 3, 1]);
  expect(ids({ generated: "sem" })).toEqual([2, 3]);
  expect(ids({ generated: "so" })).toEqual([1]);
  expect(ids({ minNoted: 0 })).toEqual([2, 3]);
  expect(ids({ minNoted: 0.5 })).toEqual([3]);
  expect(ids({ minPlayers: 50 })).toEqual([1]);
});

test("itens decisivos precisam de gente dos dois lados", () => {
  const item = (itemId: number, bought: number, winWith: number, winWithout: number | null) => ({ itemId, name: "", iconUrl: null, bought, avgBuyTimeS: null, winWith, winWithout });
  expect(keyItems([item(1, 0.99, 0.6, null), item(2, 0.05, 0.9, 0.5), item(3, 0.5, 0.6, 0.5), item(4, 0.5, 0.65, 0.5), item(5, 0.5, 0.4, 0.5), item(6, 0.95, 0.6, 0.3)]).map((i) => i.itemId)).toEqual([4, 3]);
  expect(logTicks(20, 700)).toEqual([20, 50, 100, 200, 500]);
});

test("curva de almas: diferença em fração, num eixo que não exagera", () => {
  expect(soulGaps([{ minute: 5, build: 102, hero: 100 }])[0]?.gap).toBeCloseTo(0.02);
  expect(gapTicks([0.001, -0.005])).toEqual([-0.02, -0.01, 0, 0.01, 0.02]);
  expect(gapTicks([0.07])[4]).toBe(0.1);
  expect(gapTicks([])).toHaveLength(5);
});
