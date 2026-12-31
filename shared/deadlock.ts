// Formatos das respostas de /api/deadlock usados dos dois lados. Só tipos:
// nada aqui vai para o bundle.

export type BenchmarkMetric =
  | "net_worth_per_min"
  | "kills"
  | "deaths"
  | "assists"
  | "last_hits"
  | "kda";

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

export interface NewsItem {
  id: string;
  title: string;
  date: string;
  url: string;
  source: "forum" | "steam";
  /** `balance` = atualização de jogo; `news` = evento, correção, anúncio. */
  kind: "balance" | "news";
  /** Texto puro: o HTML de origem nunca chega ao navegador. */
  text: string;
}

export interface PlayerMatch {
  id: number;
  /** Unix seconds. */
  t: number;
  heroId: number;
  mode: "normal" | "ranked" | "brawl";
  won: boolean;
  k: number;
  d: number;
  a: number;
  souls: number;
  lastHits: number;
  denies: number;
  durationS: number;
  /** Rank com que entrou na partida (tier*10 + subrank), só em ranqueada. */
  badge: number | null;
  /** Pontos de rank ganhos ou perdidos. */
  delta: number | null;
}

export type GoalMetric = "deaths" | "winRate" | "kda" | "soulsPerMin";

/** Meta semanal da pessoa. `winRate` é fração; em `deaths`, menos é melhor. */
export interface Goal {
  metric: GoalMetric;
  target: number;
  /** null = todos os heróis. */
  heroId: number | null;
}

export interface RankTier {
  tier: number;
  name: string;
  color: string | null;
  images: (string | null)[];
}

export interface PlayerResponse {
  available: boolean;
  error: string | null;
  matches: PlayerMatch[];
  /** Rank ao fim da última ranqueada; null se nunca jogou ranqueada. */
  badge: number | null;
  tiers: RankTier[];
  distribution: { badge: number; players: number }[];
  season: { name: string; start: number; end: number };
  updatedAt: string | null;
}

export interface SocialRow {
  accountId: number;
  name: string;
  avatarUrl: string | null;
  matches: number;
  wins: number;
}

export interface SocialResponse {
  available: boolean;
  error: string | null;
  mates: SocialRow[];
  enemies: SocialRow[];
}

export interface Concurrent {
  current: number;
  peak24h: number;
  asOf: string;
}

export interface PulseResponse {
  available: boolean;
  error: string | null;
  concurrent: Concurrent | null;
  /** Partidas registradas pela API comunitária por dia, só dias fechados. */
  matchesPerDay: { day: string; matches: number }[];
  /** Picos guardados pelo próprio app, um por dia. */
  peaks: PeakDay[];
}

export interface TrendsResponse {
  available: boolean;
  error: string | null;
  /** Início de cada semana (unix), mais antiga primeiro. */
  weeks: number[];
  heroes: { heroId: number; winRate: (number | null)[]; pickRate: (number | null)[] }[];
}

/** Vitórias de cada herói num rank, nos últimos 30 dias. */
export interface RankHeroesResponse {
  available: boolean;
  error: string | null;
  /** Tier de rank, ou null = todos. */
  tier: number | null;
  heroes: { heroId: number; matches: number; wins: number }[];
}

export interface BenchmarkResponse {
  available: boolean;
  error: string | null;
  heroId: number;
  /** Tier de rank comparado, ou null = todos. */
  tier: number | null;
  /** Por métrica: pontos [percentil, valor] de UMA partida. */
  metrics: Partial<Record<BenchmarkMetric, [number, number][]>>;
}

export interface MatchTimelineResponse {
  available: boolean;
  error: string | null;
  matchId: number;
  durationS: number;
  won: boolean | null;
  /** Almas ao longo da partida: do jogador e a vantagem do time dele. */
  points: { t: number; souls: number; lead: number }[];
  kills: { t: number; hero: string }[];
  deaths: { t: number; hero: string }[];
  objectives: { t: number; mine: boolean }[];
  items: { t: number; soldAt: number | null; name: string; iconUrl: string | null }[];
  players: {
    hero: string;
    iconUrl: string | null;
    mine: boolean;
    me: boolean;
    k: number;
    d: number;
    a: number;
    souls: number;
  }[];
}

/** 0 = Hidden King (Âmbar, embaixo), 1 = Archmother (Safira, em cima). */
export type MapTeam = 0 | 1;

/** Posição relativa na imagem do mapa: 0–1, a partir do canto de cima. */
export interface MapPoint {
  x: number;
  y: number;
  team?: MapTeam;
}

export type MapLayer =
  | "patron" | "walker" | "guardian" | "rift" | "urn" | "bridge"
  | "crate" | "heavyCrate" | "statue" | "campWeak" | "campMedium" | "campStrong" | "vault"
  | "snack" | "shop" | "secretShop" | "teleporter" | "rope" | "bouncePad" | "vent" | "veil";

/** Segundos: primeira aparição e intervalo até voltar. */
export interface MapTimer {
  first: number;
  every: number;
}

export interface FarmStop extends MapPoint {
  crates: number;
  heavy: number;
  camp: "campWeak" | "campMedium" | "campStrong" | "vault" | null;
}

export interface FarmRoute {
  team: MapTeam;
  lane: string;
  /** "crates" = só caixas; "full" = caixas e criaturas. */
  kind: "crates" | "full";
  start: MapPoint;
  stops: FarmStop[];
  /** Volta completa em linha reta, sem contar paredes. */
  meters: number;
}

export interface MapResponse {
  available: boolean;
  error: string | null;
  images: { base: string; midTunnels: string | null; ratTunnels: string | null };
  lanes: { name: string; color: string; points: [number, number][] }[];
  points: Record<MapLayer, MapPoint[]>;
  timers: Partial<Record<MapLayer | "midBoss", MapTimer>>;
  /** Almas por caixa: base + por minuto de partida; `chance` de 0 a 1. */
  crateSouls: Record<"crate" | "heavyCrate", { base: number; perMinute: number; chance: number }> | null;
  /** Almas pela derrubada, para o time. */
  bounties: { guardian: number; walker: number } | null;
  routes: FarmRoute[];
}

/** Médias por partida de quem usou a build; as "PerMin" são por minuto. */
export interface BuildStyle {
  kda: number;
  kills: number;
  deaths: number;
  assists: number;
  damagePerMin: number;
  takenPerMin: number;
  accuracy: number;
  headshots: number;
  soulsPerMin: number;
  lastHits: number;
  denies: number;
  objectiveDamage: number;
  level: number;
  durationS: number;
  healingPerMin: number;
  mitigatedPerMin: number;
  maxHealth: number;
}

export interface BuildRow {
  buildId: number;
  name: string;
  author: string | null;
  /** Código de idioma da Steam (22 = português do Brasil). */
  language: number | null;
  tags: number[];
  /** Feita por um site ou ferramenta, e não escrita por um jogador. */
  generated: boolean;
  /** Fração dos itens com nota escrita pelo autor (as automáticas não contam). */
  noted: number;
  /** Unix seconds. */
  updatedAt: number | null;
  matches: number;
  wins: number;
  players: number;
  /** Vitórias por semana, da mais antiga para a atual; null = poucas partidas. */
  weeks: (number | null)[];
  /** Fatia das partidas nos últimos 7 dias menos a de antes disso (fração). */
  pickShift: number | null;
  style: BuildStyle;
}

export interface BuildItemGap {
  itemId: number;
  name: string;
  iconUrl: string | null;
  /** Em quantas builds da lista o item aparece. */
  builds: number;
  /** Fração das partidas jogadas com essas builds. */
  share: number;
  /** Vitórias das builds com o item menos as das builds sem ele (fração). */
  gain: number;
}

export interface BuildListResponse {
  available: boolean;
  error: string | null;
  /** As mais jogadas primeiro; `total*` soma todas, também as que não couberam. */
  builds: BuildRow[];
  totalBuilds: number;
  totalMatches: number;
  totalWins: number;
  average: BuildStyle | null;
  /** Itens que separam as builds, do maior ganho para a maior perda. */
  items: BuildItemGap[];
  windowStart: string | null;
}

export interface BuildItemStat {
  itemId: number;
  name: string;
  iconUrl: string | null;
  /** Fração das partidas da build em que o item foi comprado. */
  bought: number;
  avgBuyTimeS: number | null;
  winWith: number;
  /** null quando quase todo mundo comprou. */
  winWithout: number | null;
}

export interface BuildStatsResponse {
  available: boolean;
  error: string | null;
  matches: number;
  winRate: number;
  items: BuildItemStat[];
  /** Almas médias ao longo da partida: a build e todos com o herói. */
  souls: { minute: number; build: number; hero: number }[];
  /** Ordem de habilidades mais seguida, ponto a ponto. */
  skillOrder: { abilities: { id: number; name: string; iconUrl: string | null }[]; points: number[]; share: number; winRate: number } | null;
  /** Fração que seguiu os 4 primeiros pontos escritos pelo autor. */
  firstPoints: { share: number; winRate: number } | null;
  matchups: { heroId: number; name: string; iconUrl: string | null; matches: number; winRate: number }[];
  durations: { fromMin: number; toMin: number | null; matches: number; winRate: number }[];
  players: { accountId: number; name: string; avatarUrl: string | null; matches: number }[];
}
