// Conquistas quase prontas: quais jogos da biblioteca estão mais perto de
// fechar. Sem rede e sem React: testado em achievementMath.test.ts.

import type { DashboardGame, HubAchievement, HubGame } from "./api";

/** Quanto se sabe das conquistas de um jogo. `total` 0 = não tem conquistas. */
export interface GameProgress {
  unlocked: number;
  total: number;
  /** Minutos jogados quando foi lido. */
  playtime: number;
  /** Quando foi lido (ms). */
  at: number;
}
export type ProgressMap = Record<string, GameProgress>;

/** Depois disso relê mesmo sem jogar: jogos ganham conquistas novas. */
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
/** O servidor devolve os detalhes de até 20 jogos por vez. */
const MAX_GAMES = 20;
const MAX_MISSING = 10;

/** Jogos que precisam ser lidos: novos, jogados desde a última vez ou lidos há
 *  muito tempo. Conquista só abre jogando, então o resto continua valendo. */
export function gamesToRead(games: DashboardGame[], known: ProgressMap, now: number): DashboardGame[] {
  return games.filter((g) => {
    if (g.playtimeForever <= 0) return false;
    const p = known[g.appid];
    return !p || p.playtime !== g.playtimeForever || (g.rtimeLastPlayed ?? 0) * 1000 > p.at || now - p.at > MAX_AGE;
  });
}

/** Jogos com metade ou mais das conquistas e até 10 faltando, os de menos
 *  faltando primeiro. */
export function closestGames(games: DashboardGame[], known: ProgressMap): number[] {
  return games
    .flatMap((g) => {
      const p = known[g.appid];
      if (!p || p.total === 0) return [];
      const missing = p.total - p.unlocked;
      return missing > 0 && missing <= MAX_MISSING && p.unlocked >= missing ? [{ appid: g.appid, missing, total: p.total }] : [];
    })
    .sort((a, b) => a.missing - b.missing || b.total - a.total)
    .slice(0, MAX_GAMES)
    .map((g) => g.appid);
}

/**
 * Pontos de raridade: 100 ÷ % global de desbloqueio, com teto de 500 por
 * conquista (raridade ≤ 0,2%) e mínimo de 1. Ex.: 50% → 2 pts, 10% → 10 pts,
 * 1% → 100 pts. Sem % global, vale 0 (não dá pra medir a raridade).
 */
export function rarityPoints(globalPct: number | null): number {
  if (globalPct === null) return 0;
  return Math.min(500, Math.max(1, Math.round(100 / Math.max(globalPct, 0.2))));
}

/** Quantos jogadores têm a mais rara das que faltam decide a dificuldade. */
export function difficulty(hardest: number | null): string {
  if (hardest === null) return "sem medida";
  if (hardest >= 20) return "fácil";
  if (hardest >= 5) return "média";
  return hardest >= 1 ? "difícil" : "muito rara";
}

export interface AlmostGame {
  appid: number;
  name: string;
  unlocked: number;
  total: number;
  /** O que falta, da mais comum para a mais rara. */
  missing: HubAchievement[];
  /** % global da mais rara das que faltam; null se alguma não tem o dado. */
  hardest: number | null;
}

/** Do mais fácil de fechar para o mais difícil: soma a raridade do que falta,
 *  então pesa tanto quantas faltam quanto o quanto são raras. */
export function rankAlmostDone(details: HubGame[]): AlmostGame[] {
  const effort = (g: AlmostGame): number =>
    // Sem o % global não dá para prometer que é fácil: vai para o fim.
    g.missing.reduce((sum, a) => sum + (a.globalPct === null ? 500 : rarityPoints(a.globalPct)), 0);
  return details
    .filter((g) => !g.error)
    .map((g): AlmostGame => {
      const missing = g.achievements
        .filter((a) => !a.achieved)
        .sort((a, b) => (b.globalPct ?? -1) - (a.globalPct ?? -1));
      return {
        appid: g.appid,
        name: g.name,
        unlocked: g.unlocked,
        total: g.total,
        missing,
        hardest: missing[missing.length - 1]?.globalPct ?? null,
      };
    })
    .filter((g) => g.missing.length > 0)
    .sort((a, b) => effort(a) - effort(b) || a.missing.length - b.missing.length);
}
