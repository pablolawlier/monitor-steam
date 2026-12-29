import { expect, test } from "vitest";
import type { NewsItem } from "../../../shared/deadlock";
import { heroPatches, translateChange } from "./patchNotes";

const NAMES = ["Mina", "Haze", "Violet", "Nurse Harrow", "The Doorman", "Mo & Krill"];
const item = (text: string, extra: Partial<NewsItem> = {}): NewsItem => ({
  id: "1", title: "Minor Update - 11-26-2026", date: "2026-11-26T20:00:00.000Z", url: "https://x.test/1",
  source: "steam", kind: "balance", text, ...extra,
});

test("traduz mudanças de número e mantém o resto como veio", () => {
  expect(translateChange("Cooldown reduced from 22s to 20s")).toBe("Recarga: 22s → 20s");
  expect(translateChange("T3 reduced from +4m Range to +3m")).toBe("T3 (alcance): +4m → +3m");
  expect(translateChange("T3 increased from +11% Amplified Damage to +12%")).toBe("T3: +11% Amplified Damage → +12%");
  expect(translateChange("Health per boon reduced by 6%")).toBe("Vida por boon: −6%");
  expect(translateChange("Cycle rate increased from 4 to 5")).toBe("Cycle rate: 4 → 5");
  expect(translateChange("Now procs on melee hits")).toBe("Now procs on melee hits");
});

test("separa as linhas do herói, com nome abreviado e citação em regra geral", () => {
  const text = [
    "- Base gun damage increased by 4% (except for Haze and Violet)",
    "- Sandbox: Added a drill where Mina uses Rake",
    "- Mina: Rake - Fixed not hitting enemies",
    "- Mina: Base health regen reduced from 2 to 1.5",
    "- Violet: Still Life - Sketches changed for Mina",
    "- Nurse: Healing Needles - Heal Per Shot reduced from 25 to 22",
  ].join("\n");
  expect(heroPatches([item(text)], "Mina", NAMES)[0]?.lines).toEqual([
    { ability: "Rake", text: "Fixed not hitting enemies", fix: true },
    { ability: null, text: "Regeneração de vida base: 2 → 1.5", fix: false },
  ]);
  expect(heroPatches([item(text)], "Haze", NAMES)[0]?.lines[0]?.text).toBe("Dano da arma base: +4% (exceto Haze e Violet)");
  expect(heroPatches([item(text)], "Nurse Harrow", NAMES)[0]?.lines).toHaveLength(1);
  expect(heroPatches([item(text)], "The Doorman", NAMES)).toEqual([]);
});

test("prévia cortada do fórum: descarta a última linha e avisa", () => {
  const preview = item("- Mina: Rake cooldown increased from 32s to 34s - Haze: Ammo increased from 20 to 25 - Mina: Rake...", {
    title: "08-22-2026 Update", date: "2026-09-16T00:00:00.000Z",
  });
  const [patch] = heroPatches([preview], "Mina", NAMES);
  expect(patch?.partial).toBe(true);
  expect(patch?.lines).toHaveLength(1);
  expect(patch?.date.slice(0, 10)).toBe("2026-08-22");
});

test("ignora notícias que não são de equilíbrio", () => {
  expect(heroPatches([item("- Mina: Ammo increased from 1 to 2", { kind: "news" })], "Mina", NAMES)).toEqual([]);
});
