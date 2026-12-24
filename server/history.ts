// Histórico diário guardado pelo app: horas de Steam por perfil e pico de
// jogadores do Deadlock. Nenhuma API devolve esse passado.

import { kvGet, kvSet } from "./kv.js";

export interface HoursDay {
  day: string;
  totalMinutes: number;
  minutes2weeks: number;
  gameCount: number;
  level: number | null;
}

export interface PeakDay {
  day: string;
  peak: number;
}

const MAX_DAYS = 730;
const PEAKS_KEY = "hist:players:deadlock";
const hoursKey = (steamId: string): string => `hist:hours:${steamId}`;

export function saoPauloDay(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}

async function load<T extends { day: string }>(key: string): Promise<T[]> {
  const raw = await kvGet(key);
  const list: unknown = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? (list as T[]) : [];
}

/** Troca ou acrescenta o dia, sem duplicar. */
export function upsertDay<T extends { day: string }>(list: T[], entry: T): T[] {
  return [...list.filter((d) => d.day !== entry.day), entry]
    .sort((a, b) => (a.day < b.day ? -1 : 1))
    .slice(-MAX_DAYS);
}

export async function loadPeaks(): Promise<PeakDay[]> {
  return load<PeakDay>(PEAKS_KEY).catch(() => []);
}

export async function recordPeak(peak: number): Promise<void> {
  const list = await load<PeakDay>(PEAKS_KEY);
  await kvSet(PEAKS_KEY, JSON.stringify(upsertDay(list, { day: saoPauloDay(), peak })));
}

/** Grava as horas de hoje e devolve o histórico. Só escreve se mudou; se o
 *  banco falhar na leitura, não escreve (apagaria o passado). */
export async function recordHours(steamId: string, today: Omit<HoursDay, "day">): Promise<HoursDay[]> {
  const list = await load<HoursDay>(hoursKey(steamId));
  const entry = { day: saoPauloDay(), ...today };
  const next = upsertDay(list, entry);
  if (JSON.stringify(next) !== JSON.stringify(list)) {
    await kvSet(hoursKey(steamId), JSON.stringify(next));
  }
  return next;
}
