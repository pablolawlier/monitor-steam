// Contas da tela de builds. Sem rede e sem React: testado em buildMath.test.ts.

import type { BuildItemStat, BuildRow } from "../../../shared/deadlock";

export type Verdict = "acima" | "perto" | "abaixo";

/** Margem (95%) de uma taxa: com poucas partidas, a diferença pode ser sorte. */
export const margin = (rate: number, matches: number): number => 1.96 * Math.sqrt((rate * (1 - rate)) / Math.max(matches, 1));

/** Só está acima ou abaixo quando a margem inteira fica do mesmo lado. */
export function verdict(rate: number, matches: number, base: number): Verdict {
  const m = margin(rate, matches);
  return rate - m > base ? "acima" : rate + m < base ? "abaixo" : "perto";
}

export const pp = (value: number): string =>
  `${(value * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" }).replace("-", "−")} p.p.`;

export const winRate = (b: Pick<BuildRow, "wins" | "matches">): number => b.wins / b.matches;

export type SortKey = "partidas" | "jogadores" | "vitorias" | "escolha" | "atualizada";

const VALUE: Record<SortKey, (b: BuildRow) => number> = {
  partidas: (b) => b.matches,
  jogadores: (b) => b.players,
  vitorias: winRate,
  escolha: (b) => b.pickShift ?? -Infinity,
  atualizada: (b) => b.updatedAt ?? 0,
};

export interface BuildFilter {
  text: string;
  tag: number | null;
  language: number | null;
  minMatches: number;
  /** Unix: só builds atualizadas a partir daqui. */
  updatedSince: number;
}

export function pickBuilds(builds: BuildRow[], f: BuildFilter, sort: SortKey, ascending: boolean): BuildRow[] {
  const text = f.text.trim().toLowerCase();
  const list = builds.filter((b) =>
    b.matches >= f.minMatches &&
    (f.tag === null || b.tags.includes(f.tag)) &&
    (f.language === null || b.language === f.language) &&
    (f.updatedSince === 0 || (b.updatedAt ?? 0) >= f.updatedSince) &&
    (text === "" || `${b.name} ${b.author ?? ""} ${b.buildId}`.toLowerCase().includes(text)));
  return list.sort((a, b) => (VALUE[sort](b) - VALUE[sort](a) || b.matches - a.matches) * (ascending ? -1 : 1));
}

/** Itens com que a build mais ganha a mais, entre os que muita gente comprou
 *  e muita gente deixou de comprar. */
export function keyItems(items: BuildItemStat[], count = 5): (BuildItemStat & { gain: number })[] {
  return items
    .flatMap((i) => (i.winWithout === null || i.bought < 0.2 || i.bought > 0.9 ? [] : [{ ...i, gain: i.winWith - i.winWithout }]))
    .filter((i) => i.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, count);
}

/** Marcas 1-2-5 para uma escala logarítmica. */
export function logTicks(low: number, high: number): number[] {
  const ticks: number[] = [];
  for (let power = 1; power <= high; power *= 10) for (const m of [1, 2, 5]) if (m * power >= low && m * power <= high) ticks.push(m * power);
  return ticks;
}
