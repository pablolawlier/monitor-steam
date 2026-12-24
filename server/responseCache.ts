// Monitor Steam — cache das respostas externas no Redis.
//
// Substitui o cache público do edge da Vercel (`s-maxage`), que tinha dois
// problemas: era consultado ANTES do login (a CDN ignora o cookie) e
// guardava falhas por horas. Aqui a leitura só acontece depois do
// `requireSession()` e só resposta completa é gravada.
//
// Fora de `api/` de propósito: todo arquivo lá vira um endpoint público.

import { gunzipSync, gzipSync } from "node:zlib";
import { kvGet, kvSet } from "./kv.js";

/**
 * - `complete`: grava no cache.
 * - `usable`: serve ao usuário, mas não grava (faltou só um enriquecimento,
 *   como o nome de um item).
 * - `failed`: prefere a última cópia completa, se houver.
 */
export type Quality = "complete" | "usable" | "failed";

/** Por quanto tempo a última cópia boa fica disponível para cobrir falhas. */
const KEEP_SECONDS = 8 * 24 * 60 * 60;
/** Teto do valor gravado (base64), para nunca esbarrar no limite do Redis. */
const MAX_VALUE_CHARS = 900_000;
const PREFIX = "mscache:v2:";

interface Entry<T> {
  savedAt: number;
  data: T;
}

async function read<T>(key: string): Promise<Entry<T> | null> {
  try {
    const raw = await kvGet(PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(gunzipSync(Buffer.from(raw, "base64")).toString("utf8")) as Entry<T>;
    return typeof entry.savedAt === "number" && entry.data ? entry : null;
  } catch {
    return null; // cache fora do ar ou corrompido: busca ao vivo
  }
}

async function write<T>(key: string, entry: Entry<T>): Promise<void> {
  try {
    const value = gzipSync(JSON.stringify(entry)).toString("base64");
    if (value.length > MAX_VALUE_CHARS) return;
    await kvSet(PREFIX + key, value, { ex: KEEP_SECONDS });
  } catch {
    // o cache é uma otimização: falhar aqui nunca derruba a resposta
  }
}

export async function cached<T extends { error: string | null }>(options: {
  key: string;
  freshSeconds: number;
  load: () => Promise<{ data: T; quality: Quality }>;
}): Promise<T> {
  const entry = await read<T>(options.key);
  if (entry && Date.now() - entry.savedAt < options.freshSeconds * 1000) return entry.data;

  const { data, quality } = await options.load();
  if (quality === "complete") {
    await write(options.key, { savedAt: Date.now(), data });
    return data;
  }
  // `updatedAt` continua o da cópia, e `error` conta que a atualização falhou.
  if (quality === "failed" && entry) return { ...entry.data, error: data.error };
  return data;
}

/** Valor auxiliar (catálogos, temporada…): guarda por `seconds` e, se a
 *  atualização falhar, usa a última cópia. Sem cópia, propaga o erro. */
export async function remember<T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> {
  const entry = await read<T>(key);
  if (entry && Date.now() - entry.savedAt < seconds * 1000) return entry.data;
  try {
    const data = await load();
    await write(key, { savedAt: Date.now(), data });
    return data;
  } catch (e) {
    if (entry) return entry.data;
    throw e;
  }
}
