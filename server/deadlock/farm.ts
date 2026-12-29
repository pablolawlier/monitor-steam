// Rotas de farm sugeridas. A API não tem rotas prontas: partindo do Guardião
// da rota, junta caixas próximas em paradas e vai incluindo a que rende mais
// almas por metro andado, até o limite da volta. Distâncias em linha reta, com
// a altura pesando o dobro: paredes não entram na conta.

import type { FarmRoute, FarmStop, MapTeam } from "../../shared/deadlock.js";

export type Vec = [number, number, number];
export type CampKind = NonNullable<FarmStop["camp"]>;

/** Unidades do jogo (polegadas). */
const METER = 39.37;
const CLUSTER = 10 * METER;
const LIMIT = { crates: 260 * METER, full: 340 * METER };
/** Valor esperado por volta dos 10 minutos; serve só para comparar paradas. */
const VALUE = { crate: 23, heavy: 76, campWeak: 49, campMedium: 98, campStrong: 217, vault: 178 };

interface Node {
  pos: Vec;
  crates: number;
  heavy: number;
  camp: CampKind | null;
  value: number;
}

const cost = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], 2 * (a[2] - b[2]));

export function clusterCrates(crates: Vec[], heavy: Vec[]): Node[] {
  const nodes: Node[] = [];
  const add = (pos: Vec, isHeavy: boolean): void => {
    let node = nodes.find((n) => cost(n.pos, pos) <= CLUSTER);
    if (!node) nodes.push((node = { pos, crates: 0, heavy: 0, camp: null, value: 0 }));
    if (isHeavy) node.heavy += 1;
    else node.crates += 1;
    node.value = node.crates * VALUE.crate + node.heavy * VALUE.heavy;
  };
  heavy.forEach((p) => add(p, true));
  crates.forEach((p) => add(p, false));
  return nodes;
}

const loopCost = (start: Vec, path: Node[]): number =>
  path.reduce((sum, n, i) => sum + cost(i ? path[i - 1]!.pos : start, n.pos), 0) +
  (path.length ? cost(path[path.length - 1]!.pos, start) : 0);

/** Desfaz cruzamentos invertendo trechos (2-opt). */
function untangle(start: Vec, path: Node[]): Node[] {
  let best = path;
  let bestCost = loopCost(start, best);
  for (let improved = true; improved; ) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const next = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const nextCost = loopCost(start, next);
        if (nextCost < bestCost - 1) {
          best = next;
          bestCost = nextCost;
          improved = true;
        }
      }
    }
  }
  return best;
}

export function planRoute(input: {
  team: MapTeam;
  lane: string;
  kind: FarmRoute["kind"];
  start: Vec;
  crates: Vec[];
  heavy: Vec[];
  camps: { pos: Vec; kind: CampKind }[];
  toPoint: (p: Vec) => { x: number; y: number };
}): FarmRoute {
  const { team, lane, kind, start, toPoint } = input;
  // Só o próprio lado do mapa: o time 0 fica embaixo (y negativo).
  const own = (p: Vec): boolean => (team === 0 ? p[1] <= 0 : p[1] >= 0);
  const pool = clusterCrates(input.crates.filter(own), input.heavy.filter(own));
  if (kind === "full") {
    for (const c of input.camps) {
      if (own(c.pos)) pool.push({ pos: c.pos, crates: 0, heavy: 0, camp: c.kind, value: VALUE[c.kind] });
    }
  }
  const limit = LIMIT[kind];
  let path: Node[] = [];
  for (;;) {
    const now = loopCost(start, path);
    let pick: { node: Node; at: number; score: number } | null = null;
    for (const node of pool) {
      if (path.includes(node)) continue;
      for (let at = 0; at <= path.length; at++) {
        const before = at ? path[at - 1]!.pos : start;
        const after = path[at]?.pos ?? start;
        const extra = cost(before, node.pos) + cost(node.pos, after) - cost(before, after);
        if (now + extra > limit) continue;
        const score = node.value / (extra + 5 * METER);
        if (!pick || score > pick.score) pick = { node, at, score };
      }
    }
    if (!pick) break;
    path = untangle(start, [...path.slice(0, pick.at), pick.node, ...path.slice(pick.at)]);
  }
  return {
    team,
    lane,
    kind,
    start: { ...toPoint(start), team },
    stops: path.map((n) => ({ ...toPoint(n.pos), crates: n.crates, heavy: n.heavy, camp: n.camp })),
    meters: Math.round(loopCost(start, path) / METER),
  };
}
