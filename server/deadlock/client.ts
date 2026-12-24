// Cliente da API comunitária do Deadlock (deadlock-api.com) e catálogos.

import { AsyncLocalStorage } from "node:async_hooks";
import { timeoutSignal } from "../http.js";
import { cached, remember, type Quality } from "../responseCache.js";

const DEADLOCK_API = "https://api.deadlock-api.com";
export const DAY = 24 * 60 * 60;

/** Upstream failures of the current request, including the ones handlers
 *  swallow (a missing item name…): such a response is never cached. */
const upstream = new AsyncLocalStorage<{ failures: number }>();

export class UpstreamNotFound extends Error {}

export async function deadlockGet(path: string): Promise<unknown> {
  try {
    return await deadlockFetch(path);
  } catch (e) {
    // 404 is a stable answer (e.g. a deleted build), not an outage.
    const store = upstream.getStore();
    if (store && !(e instanceof UpstreamNotFound)) store.failures += 1;
    throw e;
  }
}

async function deadlockFetch(path: string, retries = 2): Promise<unknown> {
  const res = await fetch(`${DEADLOCK_API}${path}`, {
    headers: { accept: "application/json", "user-agent": "MonitorSteam/1.0" },
    signal: timeoutSignal(30000),
  });
  if (res.ok) return res.json();
  await res.body?.cancel();
  // 429 = our budget, 503 = the API shedding load: both send Retry-After.
  if ((res.status === 429 || res.status === 503) && retries > 0) {
    const seconds = Number(res.headers.get("retry-after"));
    const delayMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000;
    // Waiting longer than this would only trade an error for a timeout.
    if (delayMs <= 8000) {
      await new Promise((resolve) => setTimeout(resolve, delayMs + Math.random() * 300));
      return deadlockFetch(path, retries - 1);
    }
  }
  if (res.status === 404) {
    throw new UpstreamNotFound("A API comunitária do Deadlock respondeu com erro 404.");
  }
  if (res.status === 429) {
    throw new Error("A API comunitária do Deadlock limitou as requisições por agora.");
  }
  throw new Error(`A API comunitária do Deadlock respondeu com erro ${res.status}.`);
}

/** Run one op through the Redis cache, storing only complete responses. */
export function cachedOp<T extends { error: string | null }>(
  key: string,
  freshSeconds: number,
  load: () => Promise<T>,
  isOk: (data: T) => boolean,
): Promise<T> {
  return cached({
    key,
    freshSeconds,
    load: () =>
      upstream.run({ failures: 0 }, async () => {
        const data = await load();
        const quality: Quality = !isOk(data)
          ? "failed"
          : upstream.getStore()?.failures
            ? "usable"
            : "complete";
        return { data, quality };
      }),
  });
}

/** SteamID64 -> 32-bit account id the Deadlock API keys players by. */
export function steamIdToAccountId(steamId: string): number {
  const accountId = Number(BigInt(steamId) - 76561197960265728n);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    throw new Error("Não consegui derivar a conta do Deadlock desse perfil Steam.");
  }
  return accountId;
}

export const numField = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

export const rowsOf = (raw: unknown): Record<string, unknown>[] =>
  (Array.isArray(raw) ? raw : []).filter(
    (r): r is Record<string, unknown> => typeof r === "object" && r !== null,
  );

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

// ---------------------------------------------------------------------------
// Catalogs: one bulk call each, reduced to what the app shows and kept a day.
// ---------------------------------------------------------------------------

export interface ShopItem {
  name: string;
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
}

async function catalog<T>(
  key: string,
  path: string,
  pick: (row: Record<string, unknown>) => T | null,
): Promise<Map<number, T>> {
  const entries = await remember(`catalog:${key}`, DAY, async () => {
    const list = rowsOf(await deadlockGet(path)).flatMap((row): [number, T][] => {
      const value = pick(row);
      return typeof row.id === "number" && value ? [[row.id, value]] : [];
    });
    if (list.length === 0) throw new Error("A API comunitária devolveu um catálogo vazio.");
    return list;
  });
  return new Map(entries);
}

/** Shop items by id; abilities are not in it. */
export function shopCatalog(): Promise<Map<number, ShopItem>> {
  return catalog("shop2", "/v1/assets/items/by-type/upgrade", (r) => {
    // Itens de evento vêm sem nome de exibição: "upgrade_yule_log".
    const name = text(r.name)?.replace(/^upgrade_(.+)$/, (_, id: string) =>
      id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    );
    return name
      ? {
          name,
          slotType: text(r.item_slot_type),
          tier: typeof r.item_tier === "number" ? r.item_tier : null,
          iconUrl: text(r.shop_image_webp) ?? text(r.shop_image) ?? text(r.image),
        }
      : null;
  });
}

export interface NamedAsset {
  name: string;
  iconUrl: string | null;
}

export function abilityCatalog(): Promise<Map<number, NamedAsset>> {
  return catalog("abilities", "/v1/assets/items/by-type/ability", (r) => {
    const name = text(r.name);
    return name ? { name, iconUrl: text(r.image_webp) ?? text(r.image) } : null;
  });
}

export interface HeroAsset extends NamedAsset {
  cardUrl: string | null;
}

export function heroCatalog(): Promise<Map<number, HeroAsset>> {
  return catalog("heroes", "/v1/assets/heroes", (r) => {
    const name = text(r.name);
    const images = (r.images ?? {}) as Record<string, unknown>;
    return name
      ? {
          name,
          iconUrl: text(images.icon_image_small) ?? text(images.icon_hero_card),
          cardUrl: text(images.icon_hero_card),
        }
      : null;
  });
}
