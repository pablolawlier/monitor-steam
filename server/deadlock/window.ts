// Janela dos números do meta: período + rank mínimo.

import { ApiError } from "../http.js";
import { remember } from "../responseCache.js";
import { DAY, deadlockGet, numField, rowsOf } from "./client.js";
import { fetchNews } from "./news.js";

/** Início da Beta Season 2 (05/11/2026): usado se a API não responder. */
const FALLBACK_SEASON = { name: "Beta Season 2", start: 1793908800, end: 1804802400 };

export interface MetaWindow {
  /** Unix seconds. */
  since: number;
  minBadge: number | null;
  /** Amostra mínima por linha, menor quando o recorte é menor. */
  minMatches: number;
  /** Parâmetros prontos para os endpoints de analytics. */
  query: string;
  key: string;
}

export async function currentSeason(): Promise<typeof FALLBACK_SEASON> {
  try {
    return await remember("season", DAY, async () => {
      const now = Date.now() / 1000;
      const seasons = rowsOf(await deadlockGet("/v1/assets/ranked-seasons")).map((s) => {
        const intervals = rowsOf(s.intervals);
        return {
          name: typeof s.name === "string" ? s.name : "Temporada atual",
          start: Math.min(...intervals.map((i) => numField(i.start_timestamp))),
          end: Math.max(...intervals.map((i) => numField(i.end_timestamp))),
        };
      });
      const started = seasons
        .filter((s) => Number.isFinite(s.start) && s.start > 0 && s.start <= now)
        .sort((a, b) => b.start - a.start);
      if (!started[0]) throw new Error("Sem temporada na API.");
      return started[0];
    });
  } catch {
    return FALLBACK_SEASON;
  }
}

export const PERIODS = ["temporada", "30d", "patch"] as const;
/** Rank médio mínimo da partida, pelo tier (9 = Phantom, 11 = Eternus). */
export const RANK_TIERS = [0, 7, 9, 10, 11] as const;

export async function resolveWindow(period: string | null, tier: string | null): Promise<MetaWindow> {
  const p = PERIODS.find((x) => x === (period ?? "temporada"));
  const t = RANK_TIERS.find((x) => x === Number(tier ?? 0));
  if (p === undefined || t === undefined) {
    throw new ApiError(400, "invalid_window", "Período ou rank inválido.");
  }
  const season = await currentSeason();
  let since = season.start;
  if (p === "30d") since = Math.floor(Date.now() / 1000 / DAY - 30) * DAY;
  if (p === "patch") {
    const patch = (await fetchNews()).find((n) => n.kind === "balance");
    if (patch) since = Math.floor(Date.parse(patch.date) / 1000);
  }
  const minBadge = t > 0 ? t * 10 + 1 : null;
  return {
    since,
    minBadge,
    minMatches: p === "temporada" && !minBadge ? 500 : 100,
    query: `min_unix_timestamp=${since}${minBadge ? `&min_average_badge=${minBadge}` : ""}`,
    key: `${since}:${t}`,
  };
}
