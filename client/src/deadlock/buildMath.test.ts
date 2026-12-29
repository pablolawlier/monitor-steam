import { expect, test } from "vitest";
import type { BuildRow } from "../../../shared/deadlock";
import { keyItems, logTicks, pickBuilds, pp, verdict } from "./buildMath";

const build = (buildId: number, extra: Partial<BuildRow> = {}): BuildRow => ({
  buildId, name: `Build ${buildId}`, author: null, language: 0, tags: [], updatedAt: 100, matches: 100, wins: 50, players: 10,
  weeks: [], pickShift: null, style: {} as BuildRow["style"], ...extra,
});
const all = { text: "", tag: null, language: null, minMatches: 0, updatedSince: 0 };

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

test("itens decisivos precisam de gente dos dois lados", () => {
  const item = (itemId: number, bought: number, winWith: number, winWithout: number | null) => ({ itemId, name: "", iconUrl: null, bought, avgBuyTimeS: null, winWith, winWithout });
  expect(keyItems([item(1, 0.99, 0.6, null), item(2, 0.05, 0.9, 0.5), item(3, 0.5, 0.6, 0.5), item(4, 0.5, 0.65, 0.5), item(5, 0.5, 0.4, 0.5), item(6, 0.95, 0.6, 0.3)]).map((i) => i.itemId)).toEqual([4, 3]);
  expect(logTicks(20, 700)).toEqual([20, 50, 100, 200, 500]);
});
