// Chave da Steam guardada por usuário (server/steamKeys.ts + ops novas
// em api/auth.ts + resolução em api/steam.ts).
//
// Handlers reais sobre um Redis falso (mesmo padrão de
// tests/accounts.test.ts) e um fetch falso para a Steam: a chave
// `VALID_KEY` é aceita, qualquer outra devolve 401.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import authHandler from "../api/auth.js";
import cronHandler from "../api/cron.js";
import steamHandler from "../api/steam.js";
import { createSession, hashPassword, profilesKey, userKey, USERS_SET } from "../server/authlib.js";
import {
  decryptSteamKey,
  encryptSteamKey,
  isValidSteamApiKey,
  pickSteamApiKey,
  steamKeyRedisKey,
} from "../server/steamKeys.js";

const VALID_KEY = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";
const BAD_KEY = "ffffffffffffffffffffffffffffffff";
const STEAM_ID = "76561199445885736";
const SECRET = "segredo-de-teste-com-32-bytes-0123456789";

let redis: Map<string, string | Set<string>>;
let member: string;

function run([cmd, key = "", ...args]: string[]): unknown {
  const value = redis.get(key);
  switch (cmd) {
    case "GET": return value ?? null;
    case "GETDEL": redis.delete(key); return value ?? null;
    case "SET": redis.set(key, args[0] ?? ""); return "OK";
    case "DEL": return Number(redis.delete(key));
    case "MGET": return [key, ...args].map((k) => redis.get(k) ?? null);
    case "SMEMBERS": return [...((value as Set<string>) ?? [])];
    case "SADD": {
      const set = (redis.get(key) as Set<string> | undefined) ?? new Set<string>();
      for (const m of args) set.add(m);
      redis.set(key, set);
      return set.size;
    }
    case "INCR": redis.set(key, String(Number(value ?? 0) + 1)); return Number(redis.get(key));
    case "EXPIRE": return 1;
    default: throw new Error(`unexpected ${cmd}`);
  }
}

function steamOk(url: string): boolean {
  const key = new URL(url).searchParams.get("key");
  return key === VALID_KEY;
}

beforeEach(async () => {
  redis = new Map();
  vi.stubEnv("KV_REST_API_URL", "https://kv.test");
  vi.stubEnv("KV_REST_API_TOKEN", "t");
  vi.stubEnv("STEAM_API_KEY", "");
  vi.stubEnv("STEAM_KEY_ENCRYPTION_SECRET", SECRET);
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://kv.test")) {
      const body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify(url.endsWith("/pipeline") ? body.map((c: string[]) => ({ result: run(c) })) : { result: run(body) }),
      );
    }
    if (url.includes("api.steampowered.com")) {
      if (!steamOk(url)) return new Response("{}", { status: 401 });
      if (url.includes("GetPlayerSummaries")) {
        return new Response(JSON.stringify({
          response: { players: [{ steamid: STEAM_ID, personaname: "Mem", communityvisibilitystate: 3 }] },
        }));
      }
      if (url.includes("GetOwnedGames")) {
        return new Response(JSON.stringify({
          response: { game_count: 1, games: [{ appid: 440, name: "TF2", playtime_forever: 60, playtime_2weeks: 0 }] },
        }));
      }
      if (url.includes("GetSteamLevel")) {
        return new Response(JSON.stringify({ response: { player_level: 5 } }));
      }
      return new Response("{}", { status: 404 });
    }
    return new Response("{}", { status: 404 });
  });
  const user = { email: "x@example.com", status: "approved", steamId: null, createdAt: "", approvedAt: null, approvedBy: null, lastLoginAt: null };
  redis.set(userKey("mem"), JSON.stringify({ ...user, id: "mem", name: "Mem", role: "user", passwordHash: await hashPassword("senha-antiga") }));
  redis.set(USERS_SET, new Set(["mem"]));
  redis.set(profilesKey("mem"), JSON.stringify({ profiles: [{ id: "p", name: "P", steamId: STEAM_ID }], activeId: "p", updatedAt: "" }));
  member = await createSession("mem");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type Handler = (req: any, res: any) => Promise<void>;
async function call(handler: Handler, req: Record<string, unknown>) {
  const out = { status: 0, body: null as any };
  const res: any = {
    status: (s: number) => ((out.status = s), res),
    setHeader: () => res,
    json: (b: unknown) => ((out.body = b), res),
    end: () => res,
  };
  await handler({ query: {}, headers: {}, ...req }, res);
  return out;
}
const auth = (op: string, body: object = {}, token = member) =>
  call(authHandler as Handler, { method: "POST", headers: { cookie: `ms_session=${token}` }, body: { op, ...body } });
const steam = (op: string, body: object = {}, token = member) =>
  call(steamHandler as Handler, { method: "POST", headers: { cookie: `ms_session=${token}` }, body: { op, ...body } });

// ---------------------------------------------------------------------------
// Criptografia (pura)
// ---------------------------------------------------------------------------

test("criptografia: round-trip, segredo errado e dado adulterado falham", () => {
  const stored = encryptSteamKey(VALID_KEY, SECRET);
  expect(stored.startsWith("v1:")).toBe(true);
  expect(stored).not.toContain(VALID_KEY);
  expect(decryptSteamKey(stored, SECRET)).toBe(VALID_KEY);
  // IV aleatório: duas cifras da mesma chave são diferentes.
  expect(encryptSteamKey(VALID_KEY, SECRET)).not.toBe(stored);
  expect(decryptSteamKey(stored, "outro-segredo")).toBeNull();
  expect(decryptSteamKey(stored.slice(0, -2) + "xx", SECRET)).toBeNull();
  expect(decryptSteamKey("lixo", SECRET)).toBeNull();
  expect(decryptSteamKey("", SECRET)).toBeNull();
});

test("formato da chave e ordem de resolução", () => {
  expect(isValidSteamApiKey(VALID_KEY)).toBe(true);
  expect(isValidSteamApiKey(VALID_KEY.toUpperCase())).toBe(true);
  expect(isValidSteamApiKey("curta")).toBe(false);
  expect(isValidSteamApiKey("g".repeat(32))).toBe(false);
  expect(isValidSteamApiKey("")).toBe(false);
  expect(pickSteamApiKey("explicita", "guardada", "env")).toBe("explicita");
  expect(pickSteamApiKey(null, "guardada", "env")).toBe("guardada");
  expect(pickSteamApiKey("", "guardada", "env")).toBe("guardada");
  expect(pickSteamApiKey(null, null, "env")).toBe("env");
  expect(pickSteamApiKey(null, null, null)).toBeNull();
  expect(pickSteamApiKey("  ", null, "env")).toBe("env");
});

// ---------------------------------------------------------------------------
// Ops de salvar/apagar
// ---------------------------------------------------------------------------

test("save-steam-key: chave válida persiste criptografada e me só diz que há chave", async () => {
  const saved = await auth("save-steam-key", { steamId: STEAM_ID, apiKey: VALID_KEY });
  expect(saved.status).toBe(200);
  expect(saved.body).toEqual({ ok: true, steamId: STEAM_ID, hasStoredKey: true });

  const raw = redis.get(steamKeyRedisKey("mem", STEAM_ID)) as string;
  expect(raw.startsWith("v1:")).toBe(true);
  expect(raw).not.toContain(VALID_KEY);
  expect(decryptSteamKey(raw, SECRET)).toBe(VALID_KEY);

  const me = await auth("me", {});
  expect(me.status).toBe(200);
  expect(me.body.profiles).toEqual([{ id: "p", name: "P", steamId: STEAM_ID, hasStoredKey: true }]);
  expect(JSON.stringify(me.body)).not.toContain(VALID_KEY);
});

test("save-steam-key: chave inválida ou fora do formato não guarda nada", async () => {
  const invalid = await auth("save-steam-key", { steamId: STEAM_ID, apiKey: BAD_KEY });
  expect(invalid.status).toBe(400);
  expect(invalid.body.error.code).toBe("invalid_api_key");
  expect(redis.get(steamKeyRedisKey("mem", STEAM_ID))).toBeUndefined();

  const badFormat = await auth("save-steam-key", { steamId: STEAM_ID, apiKey: "nao-e-uma-chave" });
  expect(badFormat.status).toBe(400);
  expect(badFormat.body.error.code).toBe("invalid_api_key");
  expect(redis.get(steamKeyRedisKey("mem", STEAM_ID))).toBeUndefined();

  const me = await auth("me", {});
  expect(me.body.profiles).toEqual([{ id: "p", name: "P", steamId: STEAM_ID, hasStoredKey: false }]);
});

test("save-steam-key: sem segredo no servidor, 503 e nada é guardado", async () => {
  vi.stubEnv("STEAM_KEY_ENCRYPTION_SECRET", "");
  const out = await auth("save-steam-key", { steamId: STEAM_ID, apiKey: VALID_KEY });
  expect(out.status).toBe(503);
  expect(out.body.error.code).toBe("key_storage_not_configured");
  expect(redis.get(steamKeyRedisKey("mem", STEAM_ID))).toBeUndefined();
});

test("delete-steam-key: remove e me volta a dizer que não há chave", async () => {
  expect((await auth("save-steam-key", { steamId: STEAM_ID, apiKey: VALID_KEY })).status).toBe(200);
  const deleted = await auth("delete-steam-key", { steamId: STEAM_ID });
  expect(deleted.status).toBe(200);
  expect(deleted.body).toEqual({ ok: true, steamId: STEAM_ID, hasStoredKey: false });
  expect(redis.get(steamKeyRedisKey("mem", STEAM_ID))).toBeUndefined();
  const me = await auth("me", {});
  expect(me.body.profiles[0].hasStoredKey).toBe(false);
  // Apagar de novo é idempotente.
  expect((await auth("delete-steam-key", { steamId: STEAM_ID })).status).toBe(200);
});

test("sync-profiles: apiKey no payload continua descartada e não volta na resposta", async () => {
  const out = await auth("sync-profiles", {
    profiles: [{ id: "p", name: "P", steamId: STEAM_ID, apiKey: VALID_KEY }],
    activeId: "p",
  });
  expect(out.status).toBe(200);
  expect(JSON.stringify(out.body)).not.toContain(VALID_KEY);
  const stored = JSON.parse(redis.get(profilesKey("mem")) as string);
  expect(JSON.stringify(stored)).not.toContain(VALID_KEY);
  expect(stored.profiles).toEqual([{ id: "p", name: "P", steamId: STEAM_ID }]);
});

test("sync-profiles: remover o perfil apaga a chave guardada dele", async () => {
  expect((await auth("save-steam-key", { steamId: STEAM_ID, apiKey: VALID_KEY })).status).toBe(200);
  const out = await auth("sync-profiles", { profiles: [], activeId: null });
  expect(out.status).toBe(200);
  expect(redis.get(steamKeyRedisKey("mem", STEAM_ID))).toBeUndefined();
});

// ---------------------------------------------------------------------------
// Resolução no /api/steam
// ---------------------------------------------------------------------------

test("dashboard: sem chave explícita usa a guardada; explícita vence; sem nenhuma, 400", async () => {
  const noKey = await steam("dashboard", { steamId: STEAM_ID });
  expect(noKey.status).toBe(400);
  expect(noKey.body.error.code).toBe("missing_api_key");

  expect((await auth("save-steam-key", { steamId: STEAM_ID, apiKey: VALID_KEY })).status).toBe(200);
  const withStored = await steam("dashboard", { steamId: STEAM_ID });
  expect(withStored.status).toBe(200);
  expect(withStored.body.profile.personaName).toBe("Mem");
  expect(JSON.stringify(withStored.body)).not.toContain(VALID_KEY);

  // Explícita inválida vence a guardada válida: a Steam recusa.
  const explicitBad = await steam("dashboard", { steamId: STEAM_ID, apiKey: BAD_KEY });
  expect(explicitBad.status).toBe(401);
  expect(explicitBad.body.error.code).toBe("invalid_api_key");
});

test("amigo e nome vanity usam a chave guardada da própria conta, nunca a de outra", async () => {
  const FRIEND = "76561198000000001";
  const keys: (string | null)[] = [];
  const inner = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.includes("api.steampowered.com")) return inner(input, init);
    keys.push(new URL(url).searchParams.get("key"));
    return new Response(JSON.stringify({ response: { success: 1, steamid: FRIEND, players: [] } }));
  });
  // Outra conta tem chave; esta ainda não.
  redis.set(profilesKey("outra"), JSON.stringify({ profiles: [{ id: "o", name: "O", steamId: FRIEND }], activeId: "o", updatedAt: "" }));
  redis.set(steamKeyRedisKey("outra", FRIEND), encryptSteamKey(VALID_KEY, SECRET));
  expect((await steam("dashboard", { steamId: FRIEND })).body.error.code).toBe("missing_api_key");
  expect((await steam("resolve", { input: "gabe" })).body.error.code).toBe("missing_api_key");
  expect(keys).toEqual([]);

  const own = "b".repeat(32);
  redis.set(steamKeyRedisKey("mem", STEAM_ID), encryptSteamKey(own, SECRET));
  expect((await steam("resolve", { input: "gabe" })).body).toEqual({ steamId: FRIEND });
  // Passou da resolução da chave: a Steam falsa é que não conhece o perfil.
  expect((await steam("dashboard", { steamId: FRIEND })).body.error.code).toBe("profile_not_found");
  expect(new Set(keys)).toEqual(new Set([own]));
});

test("cron: sem STEAM_API_KEY, grava as horas com a chave guardada na conta", async () => {
  vi.stubEnv("CRON_SECRET", "s");
  const cron = () => call(cronHandler as Handler, { method: "GET", headers: { authorization: "Bearer s" } });
  expect((await cron()).body.profiles).toBe(0);
  redis.set(steamKeyRedisKey("mem", STEAM_ID), encryptSteamKey(VALID_KEY, SECRET));
  expect((await cron()).body.profiles).toBe(1);
  expect(JSON.parse(redis.get(`hist:hours:${STEAM_ID}`) as string)).toEqual([
    expect.objectContaining({ totalMinutes: 60, gameCount: 1 }),
  ]);
});

test("achievements-progress: sem conquistas é 0, falha fica de fora, 429 para o lote", async () => {
  redis.set(steamKeyRedisKey("mem", STEAM_ID), encryptSteamKey(VALID_KEY, SECRET));
  const inner = globalThis.fetch;
  const read: number[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.includes("GetPlayerAchievements")) return inner(input, init);
    const appid = Number(new URL(url).searchParams.get("appid"));
    read.push(appid);
    const reply = (status: number, playerstats: object) => new Response(JSON.stringify({ playerstats }), { status });
    if (appid === 1) return reply(200, { success: true, achievements: [{ achieved: 1 }, { achieved: 0 }] });
    if (appid === 2) return reply(400, { success: false, error: "Requested app has no stats" });
    if (appid === 3) return reply(403, { success: false, error: "Profile is not public" });
    return reply(appid === 4 ? 500 : 429, {});
  });
  const ask = (appids: unknown) => steam("achievements-progress", { steamId: STEAM_ID, appids });
  expect((await ask([1, 2, 3, 4])).body).toEqual({
    games: [{ appid: 1, unlocked: 1, total: 2 }, { appid: 2, unlocked: 0, total: 0 }],
    limited: false,
  });
  read.length = 0;
  expect((await ask(Array.from({ length: 40 }, (_, i) => i + 100))).body).toEqual({ games: [], limited: true });
  expect(read.length).toBeLessThan(20);
  expect((await ask([])).body.error.code).toBe("invalid_appids");
  expect((await ask(Array.from({ length: 41 }, (_, i) => i + 1))).body.error.code).toBe("invalid_appids");
});
