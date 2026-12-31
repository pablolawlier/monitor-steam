// Monitor Steam — Deadlock (GET /api/deadlock?op=...).
//
// Só o portão de login, a validação e o cache; cada op vive em
// server/deadlock/. Formatos em docs/API-CONTRACT.md.
//
// As respostas ficam no Redis (server/responseCache.ts), lidas só DEPOIS do
// login. Nunca devolva `s-maxage` aqui: a CDN da Vercel ignora cookies e
// entregaria os dados a quem não fez login.

import { AuthApiError, requireSession } from "../server/authlib.js";
import {
  ApiError,
  isTimeoutError,
  queryParam,
  type VercelRequest,
  type VercelResponse,
} from "../server/http.js";
import { BUILD_DURATIONS, BUILD_MODES, handleBuildList, handleBuildStats, type BuildDuration, type BuildMode } from "../server/deadlock/builds.js";
import { cachedOp, steamIdToAccountId } from "../server/deadlock/client.js";
import {
  handleHeroCounters,
  handleHeroMaxFirst,
  handleHeroProfile,
  handleHeroRoster,
  handleHeroSynergy,
  handleHeroVsItems,
} from "../server/deadlock/heroes.js";
import { handleMap } from "../server/deadlock/map.js";
import { handleMatch } from "../server/deadlock/match.js";
import { handleBuildDetail, handleHeroMeta } from "../server/deadlock/meta.js";
import { fetchNews } from "../server/deadlock/news.js";
import { handlePlayer, handleSocial } from "../server/deadlock/player.js";
import { handleSounds } from "../server/deadlock/sounds.js";
import { handleStats } from "../server/deadlock/stats.js";
import { resolveWindow, type MetaWindow } from "../server/deadlock/window.js";
import { handleBenchmark, handlePulse, handleRankHeroes, handleTrends } from "../server/deadlock/world.js";

const HOUR = 60 * 60;
const isAvailable = (d: { available: boolean }): boolean => d.available;

/** Parâmetros já validados de uma chamada. */
class Params {
  constructor(private readonly query: VercelRequest["query"]) {}

  text(name: string): string | null {
    return queryParam(this.query, name);
  }

  int(name: string, min: number, max: number, fallback?: number): number {
    const raw = this.text(name);
    if ((raw === null || raw === "") && fallback !== undefined) return fallback;
    const value = Number(raw);
    if (raw === null || raw === "" || !Number.isSafeInteger(value) || value < min || value > max) {
      throw new ApiError(400, "invalid_param", `Informa um ${name} válido.`);
    }
    return value;
  }

  hero(name = "heroId"): number {
    return this.int(name, 1, 255);
  }

  account(): number {
    if (this.text("accountId")) return this.int("accountId", 1, 2 ** 32);
    const steamId = this.text("steamId")?.trim();
    if (!steamId) throw new ApiError(400, "missing_account", "Informa steamId ou accountId.");
    if (!/^\d{17}$/.test(steamId)) {
      throw new ApiError(400, "invalid_steamid", "Informa um SteamID64 válido (17 dígitos).");
    }
    try {
      return steamIdToAccountId(steamId);
    } catch (e) {
      throw new ApiError(400, "invalid_steamid", e instanceof Error ? e.message : "SteamID inválido.");
    }
  }

  buildMode(): BuildMode {
    const mode = BUILD_MODES.find((m) => m === (this.text("mode") ?? "todas"));
    if (!mode) throw new ApiError(400, "invalid_param", "Informa um mode válido.");
    return mode;
  }

  buildDuration(): BuildDuration {
    const duration = BUILD_DURATIONS.find((d) => d === (this.text("duration") ?? "todas"));
    if (!duration) throw new ApiError(400, "invalid_param", "Informa um duration válido.");
    return duration;
  }

  window(): Promise<MetaWindow> {
    return resolveWindow(this.text("period"), this.text("tier"));
  }
}

const OPS: Record<string, (p: Params) => Promise<unknown>> = {
  stats: (p) => {
    const id = p.account();
    return cachedOp(`stats:${id}`, HOUR, () => handleStats(id), (d) => d.available && !d.partial);
  },
  player: (p) => {
    const id = p.account();
    return cachedOp(`player:${id}`, HOUR / 4, () => handlePlayer(id), isAvailable);
  },
  social: (p) => {
    const id = p.account();
    return cachedOp(`social:${id}`, 12 * HOUR, () => handleSocial(id), isAvailable);
  },
  match: (p) => {
    const id = p.account();
    const matchId = p.int("matchId", 1, Number.MAX_SAFE_INTEGER);
    return cachedOp(`match:${matchId}:${id}`, 7 * 24 * HOUR, () => handleMatch(matchId, id), isAvailable);
  },
  news: async () => ({ items: await fetchNews() }),
  pulse: () => cachedOp("pulse", HOUR / 2, handlePulse, (d) => d.available && d.concurrent !== null),
  map: () => cachedOp("map", 24 * HOUR, handleMap, isAvailable),
  trends: () => cachedOp("trends", 12 * HOUR, handleTrends, isAvailable),
  benchmark: (p) => {
    const hero = p.hero();
    const tier = p.int("tier", 0, 11, 0) || null;
    return cachedOp(`benchmark:${hero}:${tier}`, 24 * HOUR, () => handleBenchmark(hero, tier), isAvailable);
  },
  "rank-heroes": (p) => {
    const tier = p.int("tier", 0, 11, 0) || null;
    return cachedOp(`rank-heroes:${tier}`, 12 * HOUR, () => handleRankHeroes(tier), isAvailable);
  },
  "hero-roster": async (p) => {
    const w = await p.window();
    return cachedOp(`hero-roster2:${w.key}`, 24 * HOUR, () => handleHeroRoster(w), isAvailable);
  },
  "hero-meta": async (p) => {
    const hero = p.hero();
    const w = await p.window();
    return cachedOp(`hero-meta:${hero}:${w.key}`, 24 * HOUR, () => handleHeroMeta(hero, w), isAvailable);
  },
  "hero-counters": async (p) => {
    const hero = p.hero();
    const w = await p.window();
    return cachedOp(`hero-counters:${hero}:${w.key}`, 24 * HOUR, () => handleHeroCounters(hero, w), isAvailable);
  },
  "hero-synergy": async (p) => {
    const hero = p.hero();
    const w = await p.window();
    return cachedOp(`hero-synergy:${hero}:${w.key}`, 24 * HOUR, () => handleHeroSynergy(hero, w), isAvailable);
  },
  "hero-max-first": async (p) => {
    const hero = p.hero();
    const w = await p.window();
    return cachedOp(`hero-max-first:${hero}:${w.key}`, 24 * HOUR, () => handleHeroMaxFirst(hero, w), isAvailable);
  },
  "hero-vs-items": async (p) => {
    const hero = p.hero();
    const enemy = p.hero("enemyId");
    const w = await p.window();
    return cachedOp(
      `hero-vs-items:${hero}:${enemy}:${w.key}`, 24 * HOUR, () => handleHeroVsItems(hero, enemy, w), isAvailable,
    );
  },
  "hero-profile": (p) => {
    const hero = p.hero();
    return cachedOp(`hero-profile2:${hero}`, 24 * HOUR, () => handleHeroProfile(hero), isAvailable);
  },
  "build-detail": (p) => {
    const hero = p.hero();
    const build = p.int("buildId", 1, Number.MAX_SAFE_INTEGER);
    return cachedOp(`build-detail3:${hero}:${build}`, 24 * HOUR, () => handleBuildDetail(hero, build), isAvailable);
  },
  builds: async (p) => {
    const hero = p.hero();
    const mode = p.buildMode();
    const duration = p.buildDuration();
    const w = await p.window();
    return cachedOp(`builds3:${hero}:${mode}:${duration}:${w.key}`, 24 * HOUR, () => handleBuildList(hero, w, mode, duration), isAvailable);
  },
  "build-stats": async (p) => {
    const hero = p.hero();
    const build = p.int("buildId", 1, Number.MAX_SAFE_INTEGER);
    const mode = p.buildMode();
    const duration = p.buildDuration();
    const w = await p.window();
    return cachedOp(
      `build-stats3:${hero}:${build}:${mode}:${duration}:${w.key}`, 24 * HOUR,
      () => handleBuildStats(hero, build, w, mode, duration), isAvailable,
    );
  },
  sounds: (p) => {
    const heroId = p.hero();
    const matchId = p.int("matchId", 0, Number.MAX_SAFE_INTEGER);
    const variant = p.int("variant", 0, 20, 0);
    const team = p.text("team");
    return cachedOp(
      `sounds:${heroId}:${team === "Team1" ? 1 : 0}:${((matchId % 10) + variant) % 10}`,
      24 * HOUR,
      () => handleSounds({ heroId, team, matchId, variant }),
      (d) => d.heroLineUrl !== null && d.patronLineUrl !== null,
    );
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  // Tudo aqui fica atrás do login: nenhum cache compartilhado pode guardar.
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") {
    res.status(405).json({ error: { code: "method_not_allowed", message: "Usa GET com ?op=..." } });
    return;
  }
  try {
    await requireSession(req);
    const op = queryParam(req.query, "op") ?? "";
    const run = Object.hasOwn(OPS, op) ? OPS[op] : undefined;
    if (!run) throw new ApiError(400, "unknown_op", "Op desconhecida.");
    res.status(200).json(await run(new Params(req.query)));
  } catch (e) {
    if (e instanceof ApiError || e instanceof AuthApiError) {
      res.status(e.status).json({ error: { code: e.code, message: e.message } });
      return;
    }
    const timeout = isTimeoutError(e);
    res.status(timeout ? 504 : 502).json({
      error: {
        code: timeout ? "upstream_timeout" : "upstream_error",
        message: timeout
          ? "A API do Deadlock demorou demais para responder. Tenta de novo."
          : "Algo deu errado ao falar com a API do Deadlock. Tenta de novo.",
      },
    });
  }
}
