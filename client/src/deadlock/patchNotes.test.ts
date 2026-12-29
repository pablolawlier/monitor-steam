import { expect, test } from "vitest";
import type { NewsItem } from "../../../shared/deadlock";
import { NEWS_PT } from "./newsPt";
import { heroPatches, newsTitle, translateChange, translateNews } from "./patchNotes";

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
  expect(translateChange("Wobble factor increased from 4 to 5")).toBe("Wobble factor: 4 → 5");
  // Sem número dos dois lados não é uma troca de valor: fica como veio.
  for (const free of ["Changed from a stun to a slow", 'T3 changed from "Immune to damage" to nothing', "Rate increased from up to 50% to 75%"]) {
    expect(translateChange(free)).toBe(free);
  }
  expect(translateChange('T1 changed from "300 Barrier to Ivy" to "+32% Slow"')).toBe('T1: "300 Barrier to Ivy" → "+32% Slow"');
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
    { ability: null, text: "Regeneração de vida base: 2 → 1,5", fix: false },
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

test("traduz o texto inteiro e deixa em inglês só o que não conhece", () => {
  const pt = { "Now procs on melee hits": "Agora é ativado em golpes corpo a corpo" };
  expect(translateNews("- Apollo: Riposte - Now procs on melee hits\n- Crates: Respawn time reduced from 180s to 165s\n- Something new", pt))
    .toBe("- Apollo: Riposte - Agora é ativado em golpes corpo a corpo\n- Caixas: Tempo para voltar: 180s → 165s\n- Something new");
  expect(heroPatches([item("- Mina: Rake - Now procs on melee hits")], "Mina", NAMES, pt)[0]?.lines[0]?.text).toBe(pt["Now procs on melee hits"]);
});

test("títulos com a data no formato brasileiro", () => {
  expect(newsTitle("Minor Update - 11-29-2026")).toBe("Atualização menor - 29/11/2026");
  expect(newsTitle("09-29-2026")).toBe("Atualização - 29/09/2026");
  expect(newsTitle("08-22-2026 Update")).toBe("Atualização - 22/08/2026");
  expect(newsTitle("Ranked - Beta Season 3")).toBe("Ranked - Beta Season 3");
});

test("a tradução guarda os mesmos números do original", () => {
  const digits = (text: string) => (text.match(/\d+/g) ?? []).sort().join(" ");
  for (const [en, pt] of Object.entries(NEWS_PT)) expect(digits(pt), en).toBe(digits(en));
});
