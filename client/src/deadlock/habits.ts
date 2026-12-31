// Quando a pessoa joga melhor. Sem rede e sem React: testado em habits.test.ts.

import type { PlayerMatch } from "../../../shared/deadlock";

/** Mais de uma hora entre o fim de uma partida e o começo da outra: parou. */
const BREAK_S = 60 * 60;
/** Abaixo disso o grupo aparece apagado e nunca vira destaque. */
export const FEW_MATCHES = 20;

export interface HabitRow {
  id: string;
  label: string;
  /** Como o grupo entra na frase do destaque. */
  phrase: string;
  matches: number;
  wins: number;
}

export interface HabitGroup {
  title: string;
  note: string;
  rows: HabitRow[];
}

interface Played {
  match: PlayerMatch;
  /** 1 = primeira partida depois de uma pausa. */
  position: number;
  /** Derrotas seguidas na mesma sessão, logo antes desta partida. */
  losses: number;
}

/** Posição de cada partida na sessão. Recebe todas as partidas, de todos os
 *  modos: tirar uma do meio mudaria a ordem das outras. */
export function inSessions(matches: PlayerMatch[]): Played[] {
  let position = 0;
  let losses = 0;
  let before: PlayerMatch | null = null;
  return [...matches].sort((a, b) => a.t - b.t).map((match) => {
    if (!before || match.t - (before.t + before.durationS) > BREAK_S) {
      position = 0;
      losses = 0;
    } else {
      losses = before.won ? 0 : losses + 1;
    }
    position += 1;
    before = match;
    return { match, position, losses };
  });
}

type Def = [id: string, label: string, phrase: string, test: (p: Played) => boolean];

const hour = (p: Played): number => new Date(p.match.t * 1000).getHours();
const weekday = (p: Played): number => new Date(p.match.t * 1000).getDay();

const DEFS: { title: string; note: string; rows: Def[] }[] = [
  {
    title: "Depois de ganhar ou perder",
    note: "O resultado da partida anterior, sem pausa de mais de uma hora entre as duas.",
    rows: [
      ["win", "Depois de vitória", "logo depois de uma vitória", (p) => p.position > 1 && p.losses === 0],
      ["loss1", "Depois de 1 derrota", "logo depois de uma derrota", (p) => p.losses === 1],
      ["loss2", "Depois de 2 ou mais", "depois de duas ou mais derrotas seguidas", (p) => p.losses >= 2],
    ],
  },
  {
    title: "Partida da sessão",
    note: "Uma sessão termina quando você para por mais de uma hora.",
    rows: [
      ["p1", "1ª partida", "na primeira partida da sessão", (p) => p.position === 1],
      ["p2", "2ª partida", "na segunda partida da sessão", (p) => p.position === 2],
      ["p3", "3ª partida", "na terceira partida da sessão", (p) => p.position === 3],
      ["p4", "4ª partida", "na quarta partida da sessão", (p) => p.position === 4],
      ["p5", "5ª em diante", "da quinta partida da sessão em diante", (p) => p.position >= 5],
    ],
  },
  {
    title: "Horário",
    note: "Hora em que a partida começou, no fuso deste aparelho.",
    rows: [
      ["h0", "Madrugada, 0h–6h", "de madrugada", (p) => hour(p) < 6],
      ["h6", "Manhã, 6h–12h", "de manhã", (p) => hour(p) >= 6 && hour(p) < 12],
      ["h12", "Tarde, 12h–18h", "à tarde", (p) => hour(p) >= 12 && hour(p) < 18],
      ["h18", "Noite, 18h–24h", "à noite", (p) => hour(p) >= 18],
    ],
  },
  {
    title: "Dia da semana",
    note: "Partida depois da meia-noite conta no dia novo.",
    rows: ([
      [1, "Segunda", "às segundas"], [2, "Terça", "às terças"], [3, "Quarta", "às quartas"], [4, "Quinta", "às quintas"],
      [5, "Sexta", "às sextas"], [6, "Sábado", "aos sábados"], [0, "Domingo", "aos domingos"],
    ] as const).map(([day, label, phrase]): Def => [`d${day}`, label, phrase, (p) => weekday(p) === day]),
  },
];

/** `all` define as sessões; só as partidas de `picked` entram na conta. */
export function habitGroups(all: PlayerMatch[], picked: PlayerMatch[]): HabitGroup[] {
  const ids = new Set(picked.map((m) => m.id));
  const played = inSessions(all).filter((p) => ids.has(p.match.id));
  return DEFS.map(({ title, note, rows }) => ({
    title,
    note,
    rows: rows.map(([id, label, phrase, test]) => {
      const list = played.filter(test);
      return { id, label, phrase, matches: list.length, wins: list.filter((p) => p.match.won).length };
    }),
  }));
}

export interface Finding {
  row: HabitRow;
  winRate: number;
  /** Taxa de vitória em todas as outras partidas do recorte. */
  others: number;
  /** false = só um indício: a diferença ainda pode ser acaso. */
  sure: boolean;
}

/** Com 19 grupos olhados de uma vez, o corte usual de 95% (1,96) quase sempre
 *  acharia algo por acaso. Com 3 isso cai para uns 5%; com 2,5, uns 20%. */
const SURE = 3;
const HINT = 2.5;

/** Grupos que fogem do resto das partidas (teste de duas proporções), do mais
 *  forte para o mais fraco. */
export function findings(groups: HabitGroup[], total: { matches: number; wins: number }): Finding[] {
  return groups
    .flatMap((g) => g.rows)
    .flatMap((row) => {
      const rest = total.matches - row.matches;
      if (row.matches < FEW_MATCHES || rest < FEW_MATCHES) return [];
      const winRate = row.wins / row.matches;
      const others = (total.wins - row.wins) / rest;
      const p = total.wins / total.matches;
      const error = Math.sqrt(p * (1 - p) * (1 / row.matches + 1 / rest));
      const z = error > 0 ? Math.abs(winRate - others) / error : 0;
      return z >= HINT ? [{ row, winRate, others, z }] : [];
    })
    .sort((a, b) => b.z - a.z)
    .map(({ row, winRate, others, z }) => ({ row, winRate, others, sure: z >= SURE }));
}
