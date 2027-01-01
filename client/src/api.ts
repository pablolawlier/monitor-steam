// Monitor Steam (standalone) — typed fetch client for the Vercel backend.
//
// Drop-in replacement for the old space-sdk action client: same function
// names the old client used (`getDashboard`, `refreshSteam`,
// `getDeadlockStats`, `getMatchCardSounds`, `getAchievements`,
// `resolveProfile`), same response shapes — with two deliberate changes,
// both documented in docs/API-CONTRACT.md:
//
//   1. Image/audio fields are DIRECT CDN URLs now (Steam CDN and the
//      Deadlock assets CDN both send `Access-Control-Allow-Origin: *`),
//      not blob keys. Field names are unchanged: `avatarUrl`,
//      `capsuleUrl`, `heroUrl`, `hero.cardUrl` / `hero.iconUrl`,
//      `item.iconUrl`, `ach.iconUrl`, `heroLineUrl` / `patronLineUrl`.
//   2. `dashboard.snapshots` holds one entry per day kept by the server.
//      The client merges it with its own copy in localStorage — see
//      `recordDailySnapshot()` below.
//
// No `@hatch/space-sdk`, no other imports. Works from any origin (the
// API sends `Access-Control-Allow-Origin: *`); set the base URL with
// `setApiBase()` when the frontend is served from another origin.

export interface ApiErrorBody {
  code: string;
  message: string;
}

import type { ProgressMap } from "./achievementMath";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Response types — field names copied exactly from docs/API-CONTRACT.md
// (which copies them from the original getDashboard / getDeadlockStats /
// getMatchCardSounds / getAchievements zod schemas).
// ---------------------------------------------------------------------------

export interface DashboardGame {
  appid: number;
  name: string;
  /** Total playtime, minutes (Steam's playtime_forever). */
  playtimeForever: number;
  /** Playtime in the last 2 weeks, minutes (Steam's playtime_2weeks). */
  playtime2weeks: number;
  /** Unix epoch seconds of last play, or null. */
  rtimeLastPlayed: number | null;
  /** Direct Steam CDN URL (library_600x900_2x.jpg), or null. */
  capsuleUrl: string | null;
  /** Direct Steam CDN URL (library_hero.jpg), or null. */
  heroUrl: string | null;
  genres: string[];
  shortDescription: string | null;
  metacritic: number | null;
  releaseDate: string | null;
  isFree: boolean | null;
  achievementsUnlocked: number | null;
  achievementsTotal: number | null;
}

export interface DashboardSnapshot {
  /** "YYYY-MM-DD" in America/Sao_Paulo. */
  day: string;
  totalMinutes: number;
  minutes2weeks: number;
  gameCount: number;
  level: number | null;
}

export interface RefreshStatus {
  key: string;
  asOf: string | null;
  attemptedAt: string | null;
  running: boolean;
  late: boolean;
  runningUntil: string | null;
  error: string | null;
  items: Record<string, { asOf: string | null; error: string | null }>;
}

export interface DashboardResponse {
  configured: boolean;
  steamId: string | null;
  /** True when the profile is not public (communityvisibilitystate != 3). */
  isPrivate: boolean;
  profile: {
    personaName: string;
    avatarUrl: string | null;
    profileUrl: string | null;
    personaState: number;
    currentAppid: number | null;
    currentGameName: string | null;
    level: number | null;
    country: string | null;
    timeCreated: number | null;
    lastLogoff: number | null;
    updatedAt: string;
  } | null;
  games: DashboardGame[];
  /** One entry per day; merged with this browser's own in recordDailySnapshot(). */
  snapshots: DashboardSnapshot[];
  /** Alias of `snapshots` (same content). */
  daily: DashboardSnapshot[];
  status: RefreshStatus;
}

export type Dashboard = DashboardResponse;
export type Game = DashboardGame;
export type Profile = NonNullable<DashboardResponse["profile"]>;

export interface DeadlockHero {
  heroId: number;
  name: string;
  matches: number;
  wins: number;
  winRate: number;
  kda: number;
  /** Unix epoch seconds of last play, or null. */
  lastPlayed: number | null;
  iconUrl: string | null;
  cardUrl: string | null;
}

export interface DeadlockItem {
  itemId: number;
  name: string;
  /** Shop category: "spirit" | "weapon" | "vitality". */
  slotType: string | null;
  tier: number | null;
  /** Recorded matches, across the full history, where the item was bought. */
  matches: number;
  iconUrl: string | null;
}

export interface DeadlockMatch {
  heroId: number;
  matchId: number;
  /** Raw API start_time ("2026-10-20 23:46:10"); date part is shown as-is. */
  startTime: string | null;
  durationS: number | null;
  won: boolean | null;
  /** "Team0" (Hidden King / Âmbar) or "Team1" (Archmother / Safira). */
  team: string | null;
  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  netWorth: number | null;
  lastHits: number | null;
  denies: number | null;
  playerLevel: number | null;
  playerDamage: number | null;
  damageTaken: number | null;
  healing: number | null;
  creepKills: number | null;
  creepDamage: number | null;
  bossDamage: number | null;
  neutralKills: number | null;
  bulletKills: number | null;
  abilityKills: number | null;
  meleeKills: number | null;
  headshotKills: number | null;
}

export interface DeadlockHeroItems {
  heroId: number;
  /** Recorded matches with this hero: the base for the item pick %. */
  matches: number;
  /** Every shop item bought with this hero (item id + matches). */
  items: { itemId: number; matches: number }[];
}

export interface DeadlockStats {
  available: boolean;
  /** Totals loaded, but the match history did not (its fields are empty). */
  partial: boolean;
  error: string | null;
  matches: number;
  wins: number;
  winRate: number;
  kills: number;
  deaths: number;
  assists: number;
  kda: number;
  heroes: DeadlockHero[];
  items: DeadlockItem[];
  itemsMatchesCovered: number;
  heroItems: DeadlockHeroItems[];
  patrons: {
    hiddenKing: { matches: number; wins: number };
    archmother: { matches: number; wins: number };
  } | null;
  recentForm: { matches: number; wins: number; results: boolean[] } | null;
  bestMatches: DeadlockMatch[];
  heroMatches: { heroId: number; matches: DeadlockMatch[] }[];
  updatedAt: string | null;
}

export type DeadlockStatsResponse = DeadlockStats;

export interface MatchCardSounds {
  heroName: string;
  /** Hero selection line, direct CDN URL (played AFTER the patron). */
  heroLineUrl: string | null;
  /** Which selection variant (1-10) was picked for this card. */
  heroLineVariant: number | null;
  /** "Hidden King" (Team0/Âmbar) or "Archmother" (Team1/Safira). */
  patronName: string;
  /** Patron praising the hero by name, direct CDN URL (played FIRST). */
  patronLineUrl: string | null;
  /** Deadlock title theme, direct CDN URL (background bed). */
  themeUrl: string | null;
  error: string | null;
  /** Aliases: same values as heroLineUrl / patronLineUrl. */
  patronUrl: string | null;
  heroUrl: string | null;
}

export interface AchievementRecent {
  name: string;
  iconUrl: string | null;
  unlockTime: number;
}

export interface AchievementsResponse {
  appid: number;
  unlocked: number | null;
  total: number | null;
  recent: AchievementRecent[];
  error: string | null;
}

export interface ResolveResponse {
  steamId: string;
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

let apiBase = "";

export function setApiBase(url: string): void {
  apiBase = url.replace(/\/$/, "");
}

function apiUrl(path: string): string {
  return `${apiBase}${path}`;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const err = (json as { error?: ApiErrorBody } | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "http_error",
      err?.message ?? `A requisição falhou (${res.status}).`,
    );
  }
  return json as T;
}

async function postSteam<T>(op: string, body: Record<string, unknown>): Promise<T> {
  return requestJson<T>(apiUrl("/api/steam"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...body }),
  });
}

// ---------------------------------------------------------------------------
// API functions — same names the old client used.
// ---------------------------------------------------------------------------

export interface DashboardArgs {
  steamId: string;
  /** Optional: overrides the server env key STEAM_API_KEY for this call. */
  apiKey?: string;
}

/** Profile + library + art URLs, read live from Steam. */
export async function getDashboard(args: DashboardArgs): Promise<DashboardResponse> {
  return postSteam<DashboardResponse>("dashboard", {
    steamId: args.steamId,
    apiKey: args.apiKey,
  });
}

/**
 * Same as getDashboard — there is no server cache in the standalone app,
 * so every dashboard read is already a fresh refresh.
 */
export async function refreshSteam(args: DashboardArgs): Promise<DashboardResponse> {
  return getDashboard(args);
}

export interface DeadlockStatsArgs {
  steamId: string;
}

/** Deadlock stats from the community API (no Steam key needed). */
/** Period and minimum rank behind every meta number. */
export interface MetaFilter {
  period: "temporada" | "30d" | "patch";
  /** Rank tier (0 = all, 9 = Phantom…). */
  tier: number;
}

export const DEFAULT_FILTER: MetaFilter = { period: "temporada", tier: 0 };

export function getDeadlock<T>(op: string, params: Record<string, string | number> = {}): Promise<T> {
  const qs = new URLSearchParams({ op });
  for (const [key, value] of Object.entries(params)) qs.set(key, String(value));
  return requestJson<T>(apiUrl(`/api/deadlock?${qs}`));
}

export async function getDeadlockStats(args: DeadlockStatsArgs): Promise<DeadlockStats> {
  const qs = new URLSearchParams({ op: "stats", steamId: args.steamId });
  const fresh = await requestJson<DeadlockStats>(apiUrl(`/api/deadlock?${qs}`));
  if (fresh.available && !fresh.partial) return fresh;
  // A failed or partial refresh never replaces the last complete stats.
  const saved = loadCachedDeadlockStats(args.steamId);
  return saved ? { ...saved.stats, error: fresh.error } : fresh;
}

// ---------------------------------------------------------------------------
// Per-hero meta (top builds, most-picked items, ability orders) — the
// community API's analytics endpoints, aggregated server-side. Refreshes
// daily upstream, so the client caches it per hero for a day.
// ---------------------------------------------------------------------------

export interface HeroMetaBuild {
  buildId: number;
  name: string;
  matches: number;
  wins: number;
  winRate: number;
  players: number;
}

export interface HeroMetaItem {
  itemId: number;
  name: string;
  /** Shop category: "spirit" | "weapon" | "vitality". */
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
  /** Player-matches where the item was bought. */
  matches: number;
  wins: number;
  winRate: number;
  /** Share of the hero's player-matches where it was bought (0-1). */
  pickRate: number;
  avgBuyTimeS: number | null;
  /** Share of purchases later sold (0-1), or null when unknown. */
  sellRate?: number | null;
  avgSellTimeS?: number | null;
  /** Average buy time as a share of match duration (0-1), or null. */
  avgBuyTimeRelative?: number | null;
  /** Win probability added vs. similar purchases, in percentage points. */
  impact: { value: number; low: number; high: number } | null;
}

export interface HeroMetaAbilityOrder {
  abilities: { itemId: number; name: string; iconUrl: string | null }[];
  matches: number;
  wins: number;
  winRate: number;
  players: number;
  /** Average game time (s) of each upgrade in the sequence, or []. */
  avgUpgradeTimesS?: number[];
  kills?: number;
  deaths?: number;
  assists?: number;
}

export interface HeroMeta {
  heroId: number;
  heroName: string;
  available: boolean;
  error: string | null;
  builds: HeroMetaBuild[];
  /** Top 15 items by pick count, most picked first. */
  items: HeroMetaItem[];
  /** Total player-matches with the hero in the window (pick % base). */
  heroMatchesTotal: number;
  abilityOrders: HeroMetaAbilityOrder[];
  /** ISO date the meta window starts at. */
  windowStart: string | null;
  updatedAt: string | null;
}

export interface HeroMetaArgs {
  heroId: number;
}

/** Top builds, most-picked items and ability orders for one hero. */
export function getHeroMeta(args: { heroId: number; filter: MetaFilter }): Promise<HeroMeta> {
  return getDeadlock("hero-meta", { heroId: args.heroId, ...args.filter });
}

// ---------------------------------------------------------------------------
// One community build in detail — its items grouped by the author's
// phases. Builds change rarely, so the client caches them per hero+build
// for a day. There is no API to favorite a build inside Deadlock; the
// UI shows the build id with a copy button instead.
// ---------------------------------------------------------------------------

export interface BuildDetailItem {
  itemId: number;
  name: string;
  /** Shop category: "spirit" | "weapon" | "vitality". */
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
  /** "upgrade" for shop items; anything else is a hero ability. */
  kind: string;
  /** What the author wrote about the item. */
  note: string | null;
}

export interface BuildDetailCategory {
  name: string;
  description: string | null;
  items: BuildDetailItem[];
}

export interface BuildDetail {
  heroId: number;
  buildId: number;
  name: string;
  description: string | null;
  available: boolean;
  error: string | null;
  categories: BuildDetailCategory[];
}

export interface BuildDetailArgs {
  heroId: number;
  buildId: number;
}

/** One build's items, grouped by phase, with names and icons resolved. */
export async function getBuildDetail(args: BuildDetailArgs): Promise<BuildDetail> {
  const qs = new URLSearchParams({
    op: "build-detail",
    heroId: String(args.heroId),
    buildId: String(args.buildId),
  });
  return requestJson<BuildDetail>(apiUrl(`/api/deadlock?${qs}`));
}

export interface MatchCardSoundsArgs {
  /** Accepted for signature compatibility; not sent (sounds need no Steam id). */
  steamId?: string;
  matchId: number;
  heroId: number;
  /** "Team0" (Hidden King) or "Team1" (Archmother); null/undefined -> Hidden King. */
  team: string | null;
  /** "Trocar fala" offset, 0-20 (default 0). */
  variant?: number;
}

// ---------------------------------------------------------------------------
// Deadlock hero glossary (tab "Deadlock") — same edge 24h + localStorage
// pattern as hero-meta. None of these need a Steam key.
// ---------------------------------------------------------------------------

export interface HeroRosterHero {
  heroId: number;
  name: string;
  complexity: number | null;
  heroType: string | null;
  tags: string[];
  gunTag: string | null;
  iconUrl: string | null;
  cardUrl: string | null;
  /** Official name lettering (white SVG). */
  nameUrl: string | null;
  colorHex: string | null;
  matches: number;
  wins: number;
  winRate: number;
  pickRate: number;
  kda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  accuracy: number;
  banRate: number | null;
  banMatches: number;
}

export interface HeroRoster {
  available: boolean;
  error: string | null;
  heroes: HeroRosterHero[];
  totalMatches: number;
  windowStart: string | null;
  updatedAt: string | null;
}

/** All 44 playable heroes with meta stats and ban rate (Season 2). */
export function getHeroRoster(filter: MetaFilter): Promise<HeroRoster> {
  return getDeadlock("hero-roster", { ...filter });
}

export interface HeroProfileAbility {
  abilityId: number;
  name: string;
  iconUrl: string | null;
  startTrained: boolean;
  /** Plain text — the server strips the API's inline HTML/SVG. */
  description: string;
  tier2: string | null;
  tier3: string | null;
  properties: { label: string; value: string }[];
}

export interface HeroProfile {
  heroId: number;
  heroName: string;
  available: boolean;
  error: string | null;
  complexity: number | null;
  heroType: string | null;
  tags: string[];
  gunTag: string | null;
  gender: string | null;
  colorHex: string | null;
  lore: string | null;
  iconUrl: string | null;
  cardUrl: string | null;
  startingStats: { label: string; value: number }[];
  levelUp: { label: string; value: number }[];
  abilities: HeroProfileAbility[];
  updatedAt: string | null;
}

/** Identity + abilities of one hero (descriptions sanitized server-side). */
export async function getHeroProfile(args: { heroId: number }): Promise<HeroProfile> {
  const qs = new URLSearchParams({ op: "hero-profile", heroId: String(args.heroId) });
  return requestJson<HeroProfile>(apiUrl(`/api/deadlock?${qs}`));
}

export interface HeroCounterRow {
  enemyHeroId: number;
  winRate: number;
  matches: number;
  kda: number;
  enemyKda: number;
  soulDiffPerMatch: number;
}

export interface HeroCounters {
  heroId: number;
  available: boolean;
  error: string | null;
  worst: HeroCounterRow[];
  best: HeroCounterRow[];
  windowStart: string | null;
  updatedAt: string | null;
}

/** 5 hardest + 5 easiest matchups for one hero (Season 2). */
export function getHeroCounters(args: { heroId: number; filter: MetaFilter }): Promise<HeroCounters> {
  return getDeadlock("hero-counters", { heroId: args.heroId, ...args.filter });
}

export interface HeroSynergyRow {
  otherHeroId: number;
  winRate: number;
  matches: number;
}

export interface HeroSynergy {
  heroId: number;
  available: boolean;
  error: string | null;
  topDuos: HeroSynergyRow[];
  windowStart: string | null;
  updatedAt: string | null;
}

/** Top 5 same-team duos for one hero (Season 2). */
export function getHeroSynergy(args: { heroId: number; filter: MetaFilter }): Promise<HeroSynergy> {
  return getDeadlock("hero-synergy", { heroId: args.heroId, ...args.filter });
}

export interface HeroMaxFirstRow {
  abilityId: number;
  name: string;
  iconUrl: string | null;
  matches: number;
  winRate: number;
  players: number;
}

export interface HeroMaxFirst {
  heroId: number;
  available: boolean;
  error: string | null;
  first: HeroMaxFirstRow[];
  unmaxed: { matches: number; winRate: number } | null;
  windowStart: string | null;
  updatedAt: string | null;
}

/** Which ability players max first with one hero (Season 2). */
export function getHeroMaxFirst(args: { heroId: number; filter: MetaFilter }): Promise<HeroMaxFirst> {
  return getDeadlock("hero-max-first", { heroId: args.heroId, ...args.filter });
}

export interface HeroVsItem {
  itemId: number;
  name: string;
  slotType: string | null;
  tier: number | null;
  iconUrl: string | null;
  matches: number;
  wins: number;
  winRate: number;
  avgBuyTimeS: number | null;
}

export interface HeroVsItems {
  heroId: number;
  enemyHeroId: number;
  available: boolean;
  error: string | null;
  items: HeroVsItem[];
  windowStart: string | null;
  updatedAt: string | null;
}

/** Top items bought with one hero in matches against one enemy hero. */
export function getHeroVsItems(args: {
  heroId: number;
  enemyHeroId: number;
  filter: MetaFilter;
}): Promise<HeroVsItems> {
  return getDeadlock("hero-vs-items", { heroId: args.heroId, enemyId: args.enemyHeroId, ...args.filter });
}

/** Voice lines + title theme for one animated Deadlock match card. */
export async function getMatchCardSounds(args: MatchCardSoundsArgs): Promise<MatchCardSounds> {
  const qs = new URLSearchParams({
    op: "sounds",
    matchId: String(args.matchId),
    heroId: String(args.heroId),
    team: args.team ?? "",
    variant: String(args.variant ?? 0),
  });
  return requestJson<MatchCardSounds>(apiUrl(`/api/deadlock?${qs}`));
}

export interface AchievementsArgs {
  steamId: string;
  appid: number;
  apiKey?: string;
}

/** Achievement progress for one owned game. */
export async function getAchievements(args: AchievementsArgs): Promise<AchievementsResponse> {
  return postSteam<AchievementsResponse>("achievements", {
    steamId: args.steamId,
    appid: args.appid,
    apiKey: args.apiKey,
  });
}

// ---------------------------------------------------------------------------
// "Caça-conquistas" hub — full achievement data for the top games by hours.
// ---------------------------------------------------------------------------

export interface HubAchievement {
  apiname: string;
  displayName: string;
  description: string | null;
  iconUrl: string | null;
  iconGrayUrl: string | null;
  achieved: boolean;
  unlockTime: number | null;
  /** Global unlock % (0–100), or null when Steam didn't return it. */
  globalPct: number | null;
}

export interface HubGame {
  appid: number;
  name: string;
  unlocked: number;
  total: number;
  error: string | null;
  achievements: HubAchievement[];
}

export interface AchievementsHubResponse {
  games: HubGame[];
  /** Games with achievement data (error === null). */
  covered: number;
  /** Appids requested by the client. */
  requested: number;
}

export interface AchievementsHubArgs {
  steamId: string;
  /** Top games by hours, max 20 — the server caps it too. */
  appids: number[];
  apiKey?: string;
}

/** Full achievement data for several owned games at once (the hub). */
export async function getAchievementsHub(
  args: AchievementsHubArgs,
): Promise<AchievementsHubResponse> {
  return postSteam<AchievementsHubResponse>("achievements-hub", {
    steamId: args.steamId,
    appids: args.appids,
    apiKey: args.apiKey,
  });
}

export interface AchievementsProgressResponse {
  /** Só os jogos lidos. `total` 0 = o jogo não tem conquistas. */
  games: { appid: number; unlocked: number; total: number }[];
  /** A Steam pediu para parar: o resto fica para depois. */
  limited: boolean;
}

/** Quantas conquistas de quantas, em até 40 jogos por chamada. */
export function getAchievementsProgress(args: AchievementsHubArgs): Promise<AchievementsProgressResponse> {
  return postSteam<AchievementsProgressResponse>("achievements-progress", {
    steamId: args.steamId,
    appids: args.appids,
    apiKey: args.apiKey,
  });
}

// ---------------------------------------------------------------------------
// Steam friends list (tab "Comparar") — the selector that lets the user
// pick 2-4 friends to compare. The server resolves names/avatars/
// visibility via GetPlayerSummaries; each friend's library is read later
// by the client with op "dashboard" per friend, with the same key.
// ---------------------------------------------------------------------------

/** Profile visibility, from Steam's `communityvisibilitystate`. */
export type FriendVisibility = "public" | "friends-only" | "private" | "unknown";

export interface SteamFriend {
  steamid: string;
  name: string;
  /** Direct Steam CDN avatar URL, or null when Steam didn't return one. */
  avatar: string | null;
  profileUrl: string | null;
  visibility: FriendVisibility;
  /** Unix epoch seconds of when the friendship started, or null. */
  friendSince: number | null;
}

export interface FriendsResponse {
  steamId: string;
  /** Number of friends returned in `friends`. */
  total: number;
  /** In the order Steam returned them (order they were added). */
  friends: SteamFriend[];
}

export interface FriendsArgs {
  steamId: string;
  /** Optional: overrides the server env key STEAM_API_KEY for this call. */
  apiKey?: string;
}

/** The Steam friends list of one profile (name/avatar/visibility per friend). */
export async function getFriends(args: FriendsArgs): Promise<FriendsResponse> {
  return postSteam<FriendsResponse>("friends", {
    steamId: args.steamId,
    apiKey: args.apiKey,
  });
}

export interface ResolveProfileArgs {
  /** Profile link, SteamID64 or vanity name (/id/…). */
  input: string;
  /** Only needed to resolve a vanity name; SteamID64/links need no key. */
  apiKey?: string;
}

/** Resolve a profile link / SteamID64 / vanity name to a SteamID64. */
export async function resolveProfile(args: ResolveProfileArgs): Promise<ResolveResponse> {
  return postSteam<ResolveResponse>("resolve", {
    input: args.input,
    apiKey: args.apiKey,
  });
}

// ---------------------------------------------------------------------------
// Steam CDN art fallbacks (cloudflare -> akamai), for <img onError>.
// The primary URLs in DashboardGame already point at cloudflare.
// ---------------------------------------------------------------------------

export function steamArtFallbacks(appid: number): { capsule: string[]; hero: string[] } {
  return {
    capsule: [
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`,
    ],
    hero: [
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_hero.jpg`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_hero.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`,
    ],
  };
}

// ---------------------------------------------------------------------------
// Daily snapshots in localStorage (replaces the old server `snapshots`
// table). Call after each successful getDashboard/refreshSteam and use
// the returned array as `dashboard.snapshots` / `dashboard.daily`.
// ---------------------------------------------------------------------------

export const DAILY_SNAPSHOTS_KEY = "monitor-steam:daily-snapshots";

/** Snapshots are stored per Steam user so switching profiles never mixes histories. */
function snapshotsKey(steamId?: string | null): string {
  return steamId ? `${DAILY_SNAPSHOTS_KEY}:${steamId}` : DAILY_SNAPSHOTS_KEY;
}
const MAX_SNAPSHOTS = 180;

function dayInSaoPaulo(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Read the locally accumulated daily snapshots for one Steam user (oldest first). */
export function loadDailySnapshots(steamId?: string | null): DashboardSnapshot[] {
  try {
    const raw = localStorage.getItem(snapshotsKey(steamId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is DashboardSnapshot =>
        typeof s === "object" &&
        s !== null &&
        typeof (s as DashboardSnapshot).day === "string" &&
        typeof (s as DashboardSnapshot).totalMinutes === "number",
    );
  } catch {
    return [];
  }
}

/**
 * Record (or refresh) today's snapshot from a fresh dashboard response
 * and return the full history, oldest first, pruned to 180 days.
 * No-op when `dashboard` has no profile/games yet.
 */
export function recordDailySnapshot(dashboard: DashboardResponse): DashboardSnapshot[] {
  const totalMinutes = dashboard.games.reduce((sum, g) => sum + g.playtimeForever, 0);
  const minutes2weeks = dashboard.games.reduce((sum, g) => sum + g.playtime2weeks, 0);
  const today: DashboardSnapshot = {
    day: dayInSaoPaulo(new Date()),
    totalMinutes,
    minutes2weeks,
    gameCount: dashboard.games.length,
    level: dashboard.profile?.level ?? null,
  };
  // Dias registrados em outro aparelho ou pelo cron chegam do servidor.
  const byDay = new Map(
    [...loadDailySnapshots(dashboard.steamId), ...dashboard.snapshots].map((s) => [s.day, s]),
  );
  const history = [...byDay.values()];
  const existing = history.findIndex((s) => s.day === today.day);
  if (existing >= 0) history[existing] = today;
  else history.push(today);
  history.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const pruned = history.slice(-MAX_SNAPSHOTS);
  try {
    localStorage.setItem(snapshotsKey(dashboard.steamId), JSON.stringify(pruned));
  } catch {
    // storage full/blocked: history just doesn't persist
  }
  return pruned;
}

/** accountId = SteamID64 - 76561197960265728 (ex.: Pabim -> 1049348100). */
export function steamIdToAccountId(steamId: string): number {
  return Number(BigInt(steamId) - 76561197960265728n);
}

// ---------------------------------------------------------------------------
// Cached Deadlock stats in localStorage (last good fetch, per user).
// The stats endpoint walks the full match history on a cold function and
// can take many seconds; the cache makes the Deadlock section render
// instantly on every load while the endpoint refreshes in the background.
// Only complete payloads are cached.
// ---------------------------------------------------------------------------

// v2: normal mode only. Older entries mix Street Brawl in and are dropped.
const DEADLOCK_CACHE_KEY = "monitor-steam:deadlock-stats-v2";
const OLD_DEADLOCK_CACHE_KEY = "monitor-steam:deadlock-stats";

interface DeadlockCacheEntry {
  savedAt: number;
  stats: DeadlockStats;
}

/** Last good Deadlock stats for one Steam user, with the time they were saved. */
export function loadCachedDeadlockStats(
  steamId: string,
): { stats: DeadlockStats; savedAt: number } | null {
  try {
    localStorage.removeItem(`${OLD_DEADLOCK_CACHE_KEY}:${steamId}`);
    const raw = localStorage.getItem(`${DEADLOCK_CACHE_KEY}:${steamId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const entry = parsed as DeadlockCacheEntry;
    if (typeof entry.savedAt !== "number") return null;
    if (typeof entry.stats !== "object" || entry.stats === null) return null;
    if (!entry.stats.available) return null;
    return { stats: entry.stats, savedAt: entry.savedAt };
  } catch {
    return null;
  }
}

export function saveCachedDeadlockStats(steamId: string, stats: DeadlockStats): void {
  // `error` set = an older copy shown again after a failed refresh.
  if (!stats.available || stats.partial || stats.error) return;
  try {
    const entry: DeadlockCacheEntry = { savedAt: Date.now(), stats };
    localStorage.setItem(`${DEADLOCK_CACHE_KEY}:${steamId}`, JSON.stringify(entry));
  } catch {
    // storage full/blocked: the section just fetches live next time
  }
}

// ---------------------------------------------------------------------------
// Cached "Caça-conquistas" hub in localStorage (last good fetch, per user).
// Same idea as the Deadlock cache: the hub walks up to 20 games × 3 Steam
// calls, so a cold load takes seconds; the cache makes the tab render
// instantly on revisit while react-query refreshes in the background.
// ---------------------------------------------------------------------------

const ACHIEVEMENTS_HUB_CACHE_KEY = "monitor-steam:achievements-hub";

interface AchievementsHubCacheEntry {
  savedAt: number;
  hub: AchievementsHubResponse;
}

/** Last good hub payload for one Steam user, with the time it was saved. */
export function loadCachedAchievementsHub(
  steamId: string,
): { hub: AchievementsHubResponse; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(`${ACHIEVEMENTS_HUB_CACHE_KEY}:${steamId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const entry = parsed as AchievementsHubCacheEntry;
    if (typeof entry.savedAt !== "number") return null;
    if (typeof entry.hub !== "object" || entry.hub === null) return null;
    if (!Array.isArray(entry.hub.games)) return null;
    return { hub: entry.hub, savedAt: entry.savedAt };
  } catch {
    return null;
  }
}

export function saveCachedAchievementsHub(steamId: string, hub: AchievementsHubResponse): void {
  try {
    const entry: AchievementsHubCacheEntry = { savedAt: Date.now(), hub };
    localStorage.setItem(`${ACHIEVEMENTS_HUB_CACHE_KEY}:${steamId}`, JSON.stringify(entry));
  } catch {
    // storage full/blocked: the tab just fetches live next time
  }
}

const progressKey = (steamId: string): string => `monitor-steam:achievements-progress:${steamId}`;

/** Progresso já lido de cada jogo da biblioteca, por appid. */
export function loadAchievementsProgress(steamId: string): ProgressMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(progressKey(steamId)) ?? "{}") as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as ProgressMap) : {};
  } catch {
    return {};
  }
}

export function saveAchievementsProgress(steamId: string, progress: ProgressMap): void {
  try {
    localStorage.setItem(progressKey(steamId), JSON.stringify(progress));
  } catch {
    // storage cheio ou bloqueado: a próxima visita lê de novo
  }
}

/** Copies older versions kept in this browser and nothing reads anymore. */
export function dropOldCaches(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (/^monitor-steam:(hero-|build-detail)/.test(key)) localStorage.removeItem(key);
    }
  } catch {
    // storage blocked
  }
}

/** Fired when the server no longer accepts this session. */
export const SIGNED_OUT_EVENT = "monitor-steam:signed-out";
