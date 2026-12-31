import { afterEach, beforeEach, expect, test, vi } from "vitest";
import handler from "../api/deadlock.js";
import { createSession, userKey } from "../server/authlib.js";

// Real handler, with a fake Upstash and a fake community API behind fetch.
const ACCOUNT = 1000;
const STATS = { op: "stats", accountId: String(ACCOUNT) };
let redis: Map<string, string>;
let upstreamCalls: string[];
/** Path prefixes that answer 500. */
let broken: string[];
let cookie: string;

const ok = (body: unknown) => new Response(JSON.stringify(body));

function match(id: number, won: boolean) {
  return {
    match_id: id,
    winning_team: won ? "Team0" : "Team1",
    players: [
      {
        account_id: ACCOUNT,
        hero_id: 1,
        team: "Team0",
        kills: 5,
        deaths: 1,
        assists: 2,
        items: [
          { item_id: 900, game_time_s: 1 }, // ability
          { item_id: 10, game_time_s: 60 },
          ...(won ? [{ item_id: 11, game_time_s: 90 }] : []),
        ],
      },
    ],
  };
}

function community(path: string): Response {
  upstreamCalls.push(path);
  if (broken.some((p) => path.startsWith(p))) return new Response("{}", { status: 500 });
  if (path.startsWith(`/v1/players/${ACCOUNT}/hero-stats`)) {
    return ok([{ hero_id: 1, matches_played: 2, wins: 1, kills: 10, deaths: 2, assists: 4 }]);
  }
  if (path.startsWith(`/v1/players/${ACCOUNT}/match-history`)) {
    const base = { hero_id: 1, start_time: 1794000000, game_mode: 1, match_mode: 1, match_result: 0, player_team: 0 };
    return ok([{ ...base, match_id: 2 }, { ...base, match_id: 1, player_team: 1 }, { ...base, match_id: 3, game_mode: 4 }]);
  }
  if (path.startsWith("/v1/matches/metadata")) return ok([match(2, true), match(1, false)]);
  if (path.startsWith("/v1/assets/items/by-type/upgrade")) {
    return ok([
      { id: 10, name: "Extra Spirit", item_slot_type: "spirit", item_tier: 1 },
      { id: 11, name: "Rapid Recharge", item_slot_type: "spirit", item_tier: 3 },
    ]);
  }
  if (/^\/v1\/assets\/heroes\/\d/.test(path)) {
    const pt = path.includes("language=brazilian");
    return ok({ name: pt ? "Bruma" : "Haze", description: { lore: pt ? "Era uma vez<br>ela" : "Once upon a time" } });
  }
  if (path.startsWith("/v1/assets/items/by-hero-id")) return ok([]);
  if (path.startsWith("/v1/assets/heroes")) return ok([{ id: 1, name: "Infernus", images: {} }]);
  return new Response("{}", { status: 404 });
}

async function call(query: Record<string, string>, withCookie = true) {
  const out = { status: 0, body: null as any, headers: {} as Record<string, string> };
  const res: any = {
    setHeader: (k: string, v: string) => ((out.headers[k.toLowerCase()] = v), res),
    status: (s: number) => ((out.status = s), res),
    json: (b: unknown) => void (out.body = JSON.parse(JSON.stringify(b))),
  };
  const req: any = { method: "GET", query, headers: withCookie ? { cookie } : {} };
  await handler(req, res);
  return out;
}

beforeEach(async () => {
  redis = new Map();
  upstreamCalls = [];
  broken = [];
  vi.stubEnv("KV_REST_API_URL", "https://redis.test");
  vi.stubEnv("KV_REST_API_TOKEN", "test");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!url.startsWith("https://redis.test")) {
      return community(url.replace("https://api.deadlock-api.com", ""));
    }
    const [cmd, key, value] = JSON.parse(String(init?.body)) as string[];
    if (cmd === "GET") return ok({ result: redis.get(key!) ?? null });
    if (cmd === "SET") redis.set(key!, value!);
    return ok({ result: "OK" });
  });
  redis.set(userKey("u1"), JSON.stringify({ id: "u1", status: "approved", role: "user" }));
  cookie = `ms_session=${await createSession("u1")}`;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("a warm cache never answers someone without a session", async () => {
  const first = await call(STATS);
  expect(first.status).toBe(200);
  expect(first.headers["cache-control"]).toBe("private, no-store");
  const anonymous = await call(STATS, false);
  expect(anonymous.status).toBe(401);
  expect(anonymous.body.available).toBeUndefined();
});

test("a complete response is reused without new upstream calls", async () => {
  const first = await call(STATS);
  const calls = upstreamCalls.length;
  expect((await call(STATS)).body).toEqual(first.body);
  expect(upstreamCalls.length).toBe(calls);
});

test("a failure is not cached: the next call recovers", async () => {
  broken = ["/v1/players"];
  expect((await call(STATS)).body.available).toBe(false);
  broken = [];
  expect((await call(STATS)).body).toMatchObject({ available: true, partial: false, error: null });
});

test("missing history is reported as partial and not cached", async () => {
  broken = ["/v1/matches"];
  expect((await call(STATS)).body).toMatchObject({ available: true, partial: true, matches: 2 });
  broken = [];
  expect((await call(STATS)).body).toMatchObject({ partial: false, itemsMatchesCovered: 2 });
});

test("a failed enrichment is served but not cached", async () => {
  broken = ["/v1/assets/heroes"];
  expect((await call(STATS)).body.heroes[0].name).toBe("Herói 1");
  broken = [];
  expect((await call(STATS)).body.heroes[0].name).toBe("Infernus");
});

test("an expired copy still covers a failed refresh", async () => {
  await call(STATS);
  vi.useFakeTimers({ now: Date.now() + 7 * 60 * 60 * 1000, toFake: ["Date"] });
  broken = ["/v1/matches"];
  const { body } = await call(STATS);
  expect(body).toMatchObject({ partial: false, itemsMatchesCovered: 2 });
  expect(body.error).toBeTruthy();
});

test("totals and history both ask for normal mode only", async () => {
  await call(STATS);
  const urls = upstreamCalls.filter((p) => p.includes("/hero-stats") || p.includes("/metadata"));
  expect(urls).toHaveLength(2);
  for (const url of urls) expect(url).toContain("game_mode=normal");
});

test("own items exclude abilities and carry their own match base", async () => {
  const { body } = await call(STATS);
  expect(body.heroItems).toEqual([
    { heroId: 1, matches: 2, items: [{ itemId: 10, matches: 2 }, { itemId: 11, matches: 1 }] },
  ]);
  expect(body.recentForm).toEqual({ matches: 2, wins: 1, results: [false, true] });
});

test("hero lore is in Portuguese, the name stays as in the game", async () => {
  broken = ["/v1/assets/heroes/13?language"];
  expect((await call({ op: "hero-profile", heroId: "13" })).body.lore).toBe("Once upon a time");
  broken = [];
  // The fallback was not cached: the translation shows up on the next call.
  expect((await call({ op: "hero-profile", heroId: "13" })).body).toMatchObject({ heroName: "Haze", lore: "Era uma vez\nela" });
  expect((await call({ op: "hero-profile", heroId: "27" })).body.lore).toContain("Kaori");
});

test("builds: averages weigh matches, and the common skill order stops at the majority", async () => {
  const { commonPath, styleOf } = await import("../server/deadlock/builds.js");
  const style = styleOf([
    { matches: 1, total_kills: 10, total_deaths: 0, total_duration_s: 600, total_net_worth: 6000 },
    { matches: 3, total_kills: 6, total_deaths: 4, total_assists: 4, total_duration_s: 1800, total_net_worth: 30000 },
  ]);
  expect(style).toMatchObject({ kills: 4, deaths: 1, kda: 5, soulsPerMin: 900, accuracy: 0 });
  const node = (path: number[], matches: number) => ({ path, matches, winRate: 0.5 });
  expect(commonPath([node([1], 90), node([2], 10), node([1, 2], 60), node([2, 9], 80), node([1, 2, 3], 40)], 100)?.path).toEqual([1, 2]);
  expect(commonPath([node([1], 30)], 100)).toBeNull();
});

test("builds: tells tool-made builds from player-written ones", async () => {
  const { authorship } = await import("../server/deadlock/builds.js");
  const info = (name: string, notes: (string | null)[]) => ({ name, details: { mod_categories: [{ mods: notes.map((annotation, i) => ({ ability_id: i + 1, annotation })) }] } });
  expect(authorship(info("Spirit [tracklock.gg]", [null]))).toEqual({ generated: true, noted: 0 });
  expect(authorship(info("X", ["57% win rate", "Picked in 80% of games", "61% WR over 300 matches", "good"]))).toEqual({ generated: true, noted: 0.25 });
  expect(authorship(info("X", ["+20% fire rate, buy vs. tanks", "core", null, null]))).toEqual({ generated: false, noted: 0.5 });
  expect(authorship({})).toEqual({ generated: false, noted: 0 });
});

test("builds: rejects an unknown mode or duration before calling the API", async () => {
  expect((await call({ op: "builds", heroId: "1", duration: "toString" })).status).toBe(400);
  expect((await call({ op: "builds", heroId: "1", mode: "x&hero_ids=2" })).status).toBe(400);
  expect(upstreamCalls).toEqual([]);
});

test("builds: items are compared by matches, leaving out the ones that split nothing", async () => {
  const { itemGaps } = await import("../server/deadlock/builds.js");
  const b = (matches: number, wins: number, ...items: number[]) => ({ matches, wins, items: new Set(items) });
  const gaps = itemGaps([b(100, 60, 1, 9), b(300, 180, 1, 9), b(100, 60, 1, 9), b(100, 50, 2, 9), b(200, 100, 2, 9), b(200, 100, 2, 9)]);
  expect(gaps.map((g) => [g.itemId, g.builds, g.share, Number(g.gain.toFixed(3))])).toEqual([[1, 3, 0.5, 0.1], [2, 3, 0.5, -0.1]]);
  expect(itemGaps([])).toEqual([]);
});

test("rank-heroes: asks for one rank only, and validates it", async () => {
  await call({ op: "rank-heroes", tier: "4" });
  expect(upstreamCalls[0]).toMatch(/game_mode=normal.*min_average_badge=41&max_average_badge=46/);
  await call({ op: "rank-heroes" });
  expect(upstreamCalls[1]).not.toContain("badge");
  expect((await call({ op: "rank-heroes", tier: "99" })).status).toBe(400);
});
