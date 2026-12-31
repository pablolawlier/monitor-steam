import { afterEach, beforeEach, expect, test, vi } from "vitest";
import authHandler from "../api/auth.js";
import cronHandler from "../api/cron.js";
import { createSession, hashPassword, profilesKey, userKey, USERS_SET, verifyPassword } from "../server/authlib.js";
import { isDiscordWebhook } from "../server/alerts.js";
import { htmlToText } from "../server/deadlock/news.js";
import { resolveWindow } from "../server/deadlock/window.js";
import { saoPauloDay, upsertDay } from "../server/history.js";
import { lastClosedWeek } from "../server/weekly.js";

// Real handlers over a fake Upstash; every other request goes to `outside`.
const HOOK = `https://discord.com/api/webhooks/123456789012345678/${"a".repeat(68)}`;
let redis: Map<string, string | Set<string>>;
let sent: { url: string; body: string }[];
let discordOk: boolean;
let badge: number;
let history: object[] | null;

function run([cmd, key = "", ...args]: string[]): unknown {
  const value = redis.get(key);
  switch (cmd) {
    case "GET": return value ?? null;
    case "GETDEL": redis.delete(key); return value ?? null;
    case "SET": redis.set(key, args[0] ?? ""); return "OK";
    case "DEL": return Number(redis.delete(key));
    case "MGET": return [key, ...args].map((k) => redis.get(k) ?? null);
    case "SMEMBERS": return [...((value as Set<string>) ?? [])];
    case "INCR": redis.set(key, String(Number(value ?? 0) + 1)); return Number(redis.get(key));
    case "EXPIRE": return 1;
    default: throw new Error(`unexpected ${cmd}`);
  }
}

function outside(url: string, init?: RequestInit): Response {
  const json = (body: unknown) => new Response(JSON.stringify(body));
  if (url.startsWith("https://discord.com/")) {
    sent.push({ url, body: String(init?.body) });
    return new Response(null, { status: discordOk ? 204 : 404 });
  }
  if (url.includes("GetOwnedGames")) return json({ response: { games: [{ playtime_forever: 600, playtime_2weeks: 60 }] } });
  if (url.includes("/match-history")) return history ? json(history) : new Response("{}", { status: 500 });
  if (url.includes("/rank")) return json({ badge });
  return new Response("{}", { status: 404 });
}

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
const auth = (op: string, body: object = {}, token = "") =>
  call(authHandler as Handler, { method: "POST", headers: { cookie: `ms_session=${token}` }, body: { op, ...body } });
const cron = (secret: string) => call(cronHandler as Handler, { method: "GET", headers: { authorization: `Bearer ${secret}` } });

let admin: string;
let member: string;

beforeEach(async () => {
  redis = new Map();
  sent = [];
  discordOk = true;
  badge = 91;
  history = [];
  vi.stubEnv("KV_REST_API_URL", "https://kv.test");
  vi.stubEnv("KV_REST_API_TOKEN", "t");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  vi.stubEnv("STEAM_API_KEY", "key");
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith("https://kv.test")) return outside(url, init);
    const body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify(url.endsWith("/pipeline") ? body.map((c: string[]) => ({ result: run(c) })) : { result: run(body) }));
  });
  const user = { email: "x@example.com", status: "approved", steamId: null, createdAt: "", approvedAt: null, approvedBy: null, lastLoginAt: null };
  redis.set(userKey("adm"), JSON.stringify({ ...user, id: "adm", name: "Adm", role: "admin", passwordHash: "x" }));
  redis.set(userKey("mem"), JSON.stringify({ ...user, id: "mem", name: "Mem", role: "user", passwordHash: await hashPassword("senha-antiga") }));
  redis.set(USERS_SET, new Set(["adm", "mem"]));
  redis.set(profilesKey("mem"), JSON.stringify({ profiles: [{ id: "p", name: "P", steamId: "76561199445885736" }], activeId: "p", updatedAt: "" }));
  admin = await createSession("adm");
  member = await createSession("mem");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("reset link: admin only, works once, ends open sessions", async () => {
  expect((await auth("create-reset", { userId: "mem" }, member)).status).toBe(403);
  const { token } = (await auth("create-reset", { userId: "mem" }, admin)).body;
  expect([...redis.keys()].join()).not.toContain(token);
  expect((await auth("me", {}, member)).status).toBe(200);
  await new Promise((r) => setTimeout(r, 5));

  // A weak password must not burn the link.
  expect((await auth("reset-password", { token, password: "curta" })).body.error.code).toBe("invalid_password");
  expect((await auth("reset-password", { token, password: "senha-nova-1" })).status).toBe(200);
  expect((await auth("reset-password", { token, password: "senha-nova-2" })).body.error.code).toBe("invalid_reset");

  const saved = JSON.parse(redis.get(userKey("mem")) as string);
  expect(await verifyPassword("senha-nova-1", saved.passwordHash)).toBe(true);
  expect((await auth("me", {}, member)).status).toBe(401);
  await new Promise((r) => setTimeout(r, 5));
  expect((await auth("me", {}, await createSession("mem"))).status).toBe(200);
});

test("set-role: a rejected admin does not count as a remaining admin", async () => {
  expect((await auth("set-role", { userId: "mem", role: "admin" }, admin)).status).toBe(200);
  expect((await auth("reject", { userId: "mem" }, admin)).status).toBe(200);
  expect((await auth("set-role", { userId: "adm", role: "user" }, admin)).body.error.code).toBe("last_admin");
  // Demoting the rejected one is fine, and so is stepping down with another approved admin.
  expect((await auth("set-role", { userId: "mem", role: "user" }, admin)).status).toBe(200);
  await auth("approve", { userId: "mem" }, admin);
  await auth("set-role", { userId: "mem", role: "admin" }, admin);
  expect((await auth("set-role", { userId: "adm", role: "user" }, admin)).status).toBe(200);
});

test("login: wrong guesses block the guesser, not the account owner", async () => {
  redis.set("msauth:email:mem@example.com", "mem");
  const login = (password: string, ip: string) =>
    call(authHandler as Handler, {
      method: "POST",
      headers: { "x-forwarded-for": ip },
      body: { op: "login", email: "mem@example.com", password },
    });
  for (let i = 0; i < 5; i++) expect((await login("errada-123", "9.9.9.9")).status).toBe(401);
  expect((await login("senha-antiga", "9.9.9.9")).status).toBe(429);
  expect((await login("senha-antiga", "1.1.1.1")).status).toBe(200);

  // Entering clears this device's earlier mistakes.
  for (let i = 0; i < 4; i++) await login("errada-123", "2.2.2.2");
  expect((await login("senha-antiga", "2.2.2.2")).status).toBe(200);
  expect((await login("senha-antiga", "2.2.2.2")).status).toBe(200);

  // Spread over many IPs, the account cap still holds.
  redis.set("msauth:rl:login:email:mem@example.com", "100");
  expect((await login("senha-antiga", "3.3.3.3")).status).toBe(429);
});

test("alerts: only Discord URLs, and the URL never comes back", async () => {
  expect(isDiscordWebhook("https://discord.com.evil.test/api/webhooks/1/a")).toBe(false);
  expect(isDiscordWebhook("http://169.254.169.254/")).toBe(false);
  expect((await auth("alerts-save", { webhook: "https://evil.test/", news: true }, member)).status).toBe(400);
  expect((await auth("alerts-get")).status).toBe(401);
  const saved = await auth("alerts-save", { webhook: HOOK, rank: true }, member);
  expect(saved.body).toEqual({ configured: true, news: false, rank: true, weekly: false });
  expect(JSON.stringify((await auth("alerts-get", {}, member)).body)).not.toContain("webhooks");
  expect(sent).toHaveLength(1);
});

test("goals: per account and profile, bad input never overwrites", async () => {
  const steamId = "76561198000000001";
  const goal = { metric: "deaths", target: 5, heroId: null };
  expect((await auth("goals-get", { steamId })).status).toBe(401);
  expect((await auth("goals-save", { steamId, goals: [goal, { ...goal, target: 4 }] }, member)).body.goals).toEqual([{ ...goal, target: 4 }]);
  for (const bad of [{ ...goal, target: "5" }, { ...goal, target: -1 }, { ...goal, metric: "toString" }, { ...goal, heroId: 1.5 }, null]) {
    expect((await auth("goals-save", { steamId, goals: [bad] }, member)).body.error.code).toBe("invalid_goals");
  }
  expect((await auth("goals-save", { steamId: "1", goals: [] }, member)).status).toBe(400);
  expect((await auth("goals-get", { steamId }, member)).body.goals).toEqual([{ ...goal, target: 4 }]);
  expect((await auth("goals-get", { steamId: "76561198000000002" }, member)).body.goals).toEqual([]);
  expect((await auth("goals-get", { steamId }, admin)).body.goals).toEqual([]);
  await auth("goals-save", { steamId, goals: [] }, member);
  expect((await auth("goals-get", { steamId }, member)).body.goals).toEqual([]);
});

test("cron: needs the secret, one entry per day, alerts on rank change", async () => {
  expect((await cron("wrong")).status).toBe(401);
  vi.stubEnv("CRON_SECRET", "");
  expect((await cron("")).status).toBe(401);
  vi.stubEnv("CRON_SECRET", "cron-secret");

  await auth("alerts-save", { webhook: HOOK, rank: true }, member);
  sent = [];
  expect((await cron("cron-secret")).body).toMatchObject({ profiles: 1, alerts: 0 });
  await cron("cron-secret");
  const hours = JSON.parse(redis.get("hist:hours:76561199445885736") as string);
  expect(hours).toEqual([expect.objectContaining({ day: saoPauloDay(), totalMinutes: 600 })]);

  // Discord down: the change must be announced on the next run instead.
  badge = 92;
  discordOk = false;
  expect((await cron("cron-secret")).body.alerts).toBe(0);
  discordOk = true;
  sent = [];
  expect((await cron("cron-secret")).body.alerts).toBe(1);
  expect(sent[0]?.body).toContain("Subiu");
  expect((await cron("cron-secret")).body.alerts).toBe(0);
});

test("cron: the weekly summary goes out once, and a failure is retried", async () => {
  await auth("alerts-save", { webhook: HOOK, weekly: true }, member);
  const t = Date.parse(`${lastClosedWeek()}T20:00:00-03:00`) / 1000;
  const goal = { metric: "deaths", target: 5, heroId: null };
  await auth("goals-save", { steamId: "76561199445885736", goals: [goal] }, member);
  history = null;
  sent = [];
  expect((await cron("cron-secret")).body.alerts).toBe(0);
  history = [1, 2, 3].map((id) => ({
    match_id: id, start_time: t + id * 3000, hero_id: 1, match_mode: 1, game_mode: 1, match_result: 0, player_team: 0,
    player_kills: 5, player_deaths: 4, player_assists: 5, net_worth: 30000, match_duration_s: 1800,
  }));
  discordOk = false;
  expect((await cron("cron-secret")).body.alerts).toBe(0);
  discordOk = true;
  sent = [];
  expect((await cron("cron-secret")).body.alerts).toBe(1);
  expect(sent[0]?.body).toContain("3 partidas, 3 vitórias");
  expect(sent[0]?.body).toContain("**cumprida**");
  expect((await cron("cron-secret")).body.alerts).toBe(0);
  // Desligar e ligar de novo não repete a mesma semana.
  await auth("alerts-save", { weekly: false }, member);
  await auth("alerts-save", { weekly: true }, member);
  expect((await cron("cron-secret")).body.alerts).toBe(0);
});

test("news text carries no markup", () => {
  const text = htmlToText('<p>Haze &amp; Wraith</p><script>alert(1)</script><img src=x onerror="a()"><ul><li>nerf</li></ul>');
  expect(text).toContain("Haze & Wraith");
  expect(text).toContain("nerf");
  expect(text).not.toMatch(/[<>]|alert|onerror/);
});

test("history keeps one row per day, in order", () => {
  const list = upsertDay(upsertDay([{ day: "2026-12-02", v: 1 }], { day: "2026-12-01", v: 2 }), { day: "2026-12-02", v: 3 });
  expect(list).toEqual([{ day: "2026-12-01", v: 2 }, { day: "2026-12-02", v: 3 }]);
});

test("window parameters are validated and separate the cache", async () => {
  await expect(resolveWindow("ontem", null)).rejects.toMatchObject({ code: "invalid_window" });
  await expect(resolveWindow(null, "5")).rejects.toMatchObject({ code: "invalid_window" });
  const all = await resolveWindow(null, null);
  const high = await resolveWindow(null, "10");
  expect(high.query).toContain("min_average_badge=101");
  expect(high.key).not.toBe(all.key);
});
