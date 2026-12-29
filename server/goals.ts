// Metas pessoais no Deadlock, por conta e por perfil Steam. O progresso é
// calculado no navegador, a partir das partidas (client/src/deadlock/goals.ts).

import type { Goal, GoalMetric } from "../shared/deadlock.js";
import { kvGet, kvSet } from "./kv.js";

const goalsKey = (userId: string): string => `msauth:goals:${userId}`;

/** Faixa aceita de cada alvo; `winRate` é fração (0,55 = 55%). */
const RANGES: Record<GoalMetric, [number, number]> = {
  deaths: [0.1, 50],
  winRate: [0.01, 1],
  kda: [0.1, 100],
  soulsPerMin: [1, 10000],
};
const MAX_GOALS = 8;
const MAX_PROFILES = 20;

/** Lista conferida, ou null se algo vier fora do formato. */
export function parseGoals(value: unknown): Goal[] | null {
  if (!Array.isArray(value) || value.length > MAX_GOALS) return null;
  const goals = new Map<string, Goal>();
  for (const raw of value as unknown[]) {
    if (typeof raw !== "object" || raw === null) return null;
    const { metric, target, heroId } = raw as Record<string, unknown>;
    if (typeof metric !== "string" || !Object.hasOwn(RANGES, metric)) return null;
    const [min, max] = RANGES[metric as GoalMetric];
    if (typeof target !== "number" || !(target >= min && target <= max)) return null;
    if (heroId !== null && !(Number.isInteger(heroId) && (heroId as number) > 0 && (heroId as number) < 10000)) return null;
    goals.set(`${metric}:${String(heroId)}`, { metric: metric as GoalMetric, target, heroId: heroId as number | null });
  }
  return [...goals.values()];
}

async function loadAll(userId: string): Promise<Record<string, Goal[]>> {
  const raw = await kvGet(goalsKey(userId));
  return raw ? (JSON.parse(raw) as Record<string, Goal[]>) : {};
}

export async function loadGoals(userId: string, steamId: string): Promise<Goal[]> {
  return (await loadAll(userId))[steamId] ?? [];
}

export async function saveGoals(userId: string, steamId: string, goals: Goal[]): Promise<void> {
  const all = await loadAll(userId);
  // O perfil salvo por último vai para o fim; passando do teto, sai o mais antigo.
  delete all[steamId];
  if (goals.length > 0) all[steamId] = goals;
  await kvSet(goalsKey(userId), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-MAX_PROFILES))));
}
