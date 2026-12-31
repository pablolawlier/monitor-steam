// Com quem jogar: junta o desempenho da pessoa com o do herói no rank dela.
// Sem rede e sem React: testado em picks.test.ts.

import type { PlayerMatch } from "../../../shared/deadlock";

const DAY = 24 * 60 * 60;
/** A cada 60 dias, uma partida passa a valer metade: conta mais o "agora". */
const HALF_LIFE = 60 * DAY;
/** Partidas de herói que o rank "empresta" à estimativa: com 30 partidas suas,
 *  metade do número é seu e metade é o que se espera de você com ele. */
const PRIOR = 30;
/** Heróis com pouca gente jogando no rank são puxados para 50%. */
const META_PRIOR = 500;
/** Com menos que isso nos últimos 90 dias, o herói não é "seu" agora. */
export const MIN_MINE = 10;
/** Distância da sua média para um herói ser bom ou ruim para você. */
const MARGIN = 0.01;

export interface MetaRow {
  heroId: number;
  matches: number;
  wins: number;
}

export interface Pick {
  heroId: number;
  /** Partidas e vitórias suas nos últimos 90 dias. */
  matches: number;
  wins: number;
  /** Taxa de vitória do herói no rank. */
  meta: number;
  /** Chance de vitória estimada para você com ele. */
  estimate: number;
}

export interface Picks {
  /** Estimativa com os heróis que você já joga, ponderada pelo uso. */
  average: number;
  play: Pick[];
  /** Fortes no rank que você quase não joga. Sem partidas suas, `estimate`
   *  aqui é só suposição: a tela mostra `meta`. */
  tryOut: Pick[];
  avoid: Pick[];
}

export function pickHeroes(all: PlayerMatch[], meta: MetaRow[], now: number): Picks {
  const rates = new Map(
    meta.map((h) => [h.heroId, (h.wins + META_PRIOR / 2) / (h.matches + META_PRIOR)]),
  );
  const mine = all.filter((m) => m.mode !== "brawl" && rates.has(m.heroId));
  const weight = (m: PlayerMatch): number => 0.5 ** (Math.max(0, now - m.t) / HALF_LIFE);

  // Quanto você ganha além do esperado para os heróis que joga. Uma pessoa
  // acima da média do rank leva essa vantagem para qualquer herói.
  let played = 0;
  let extra = 0;
  const heroes = new Map<number, { weight: number; wins: number; matches: number; recentWins: number }>();
  for (const m of mine) {
    const w = weight(m);
    const won = m.won ? 1 : 0;
    played += w;
    extra += w * (won - rates.get(m.heroId)!);
    const h = heroes.get(m.heroId) ?? { weight: 0, wins: 0, matches: 0, recentWins: 0 };
    h.weight += w;
    h.wins += w * won;
    if (m.t >= now - 90 * DAY) {
      h.matches += 1;
      h.recentWins += won;
    }
    heroes.set(m.heroId, h);
  }
  const edge = extra / (played + PRIOR);

  const picks = [...rates].map(([heroId, rate]): Pick => {
    const h = heroes.get(heroId);
    const expected = rate + edge;
    const estimate = ((h?.wins ?? 0) + PRIOR * expected) / ((h?.weight ?? 0) + PRIOR);
    return {
      heroId,
      matches: h?.matches ?? 0,
      wins: h?.recentWins ?? 0,
      meta: rate,
      estimate: Math.min(1, Math.max(0, estimate)),
    };
  });

  const known = picks.filter((p) => p.matches >= MIN_MINE);
  const total = known.reduce((n, p) => n + p.matches, 0);
  const average = total > 0 ? known.reduce((n, p) => n + p.estimate * p.matches, 0) / total : 0.5 + edge;
  const best = (a: Pick, b: Pick): number => b.estimate - a.estimate;

  // Com um ou dois heróis só, "acima da sua média" não quer dizer nada.
  const compare = known.length >= 3;
  return {
    average,
    play: known.filter((p) => !compare || p.estimate >= average).sort(best).slice(0, 3),
    tryOut: picks.filter((p) => p.matches < MIN_MINE && p.meta >= 0.51).sort((a, b) => b.meta - a.meta).slice(0, 3),
    avoid: compare ? known.filter((p) => p.estimate < average - MARGIN).sort((a, b) => a.estimate - b.estimate).slice(0, 3) : [],
  };
}
