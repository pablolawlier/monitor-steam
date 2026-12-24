import { beforeEach, expect, test, vi } from "vitest";
import { getDeadlockStats, saveCachedDeadlockStats, type DeadlockStats } from "./api";
import { forgetProfiles, loadProfiles, mergeProfiles, saveProfiles, type SteamUser } from "./profiles";

const seed: SteamUser = { id: "seed", name: "Seed", steamId: "0" };
const ana: SteamUser = { id: "a", name: "Ana", steamId: "1", apiKey: "KEY" };
const bia: SteamUser = { id: "b", name: "Bia", steamId: "2" };
const ref = ({ id, name, steamId }: SteamUser) => ({ id, name, steamId });

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});

test("one account never sees another account's profiles", () => {
  saveProfiles("account-1", { users: [ana], activeId: "a", dirty: false });
  expect(loadProfiles("account-2")).toBeNull();
  expect(mergeProfiles({ profiles: [], activeId: null }, loadProfiles("account-2"), seed).users).toEqual([seed]);
});

test("a profile removed on another device does not come back", () => {
  const local = { users: [ana, bia], activeId: "b", dirty: false };
  const merged = mergeProfiles({ profiles: [ref(ana)], activeId: "a" }, local, seed);
  expect(merged).toEqual({ users: [ana], activeId: "a" }); // and keeps the local key
});

test("changes the server never received are kept", () => {
  const local = { users: [ana, bia], activeId: "b", dirty: true };
  const merged = mergeProfiles({ profiles: [ref(ana)], activeId: "a" }, local, seed);
  expect(merged).toEqual({ users: [ana, bia], activeId: "b" });
});

test("logging out erases Steam keys, but not an unsynced list", () => {
  saveProfiles("x", { users: [ana], activeId: "a", dirty: false });
  forgetProfiles("x");
  expect(loadProfiles("x")).toBeNull();
  saveProfiles("x", { users: [ana], activeId: "a", dirty: true });
  forgetProfiles("x");
  expect(loadProfiles("x")?.users).toEqual([ref(ana)]);
});

test("a partial refresh does not replace the last complete stats", async () => {
  const good = { available: true, partial: false, error: null, matches: 9 } as DeadlockStats;
  saveCachedDeadlockStats("1", good);
  const partial = { ...good, partial: true, error: "caiu", matches: 10 };
  saveCachedDeadlockStats("1", partial);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(partial)));
  expect(await getDeadlockStats({ steamId: "1" })).toEqual({ ...good, error: "caiu" });
});
