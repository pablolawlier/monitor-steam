import type {
  Dashboard,
  Game,
  Profile,
} from "./api";

export type { Dashboard, DeadlockStats, Game, Profile } from "./api";

/** Deadlock: no Steam achievements/stats; community API fills the gap. */
export const DEADLOCK_APPID = 1422450;

/** 0.497 -> "49,7%" */
export function formatPct(rate: number): string {
  return `${(rate * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

/**
 * Current streak from a win/loss sequence (oldest first, most recent
 * last): how many wins or losses in a row the sequence ends with.
 */
export function recentStreak(results: boolean[]): { kind: "win" | "loss"; count: number } | null {
  const last = results[results.length - 1];
  if (last === undefined) return null;
  let count = 0;
  for (let i = results.length - 1; i >= 0 && results[i] === last; i--) count += 1;
  return { kind: last ? "win" : "loss", count };
}

/** 3.03 -> "3,03" */
export function formatKda(kda: number): string {
  return kda.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Steam playtime is in minutes. "466h", "21,5h", "45min". */
export function formatHours(minutes: number): string {
  if (minutes <= 0) return "0h";
  if (minutes < 60) return `${minutes}min`;
  const hours = minutes / 60;
  if (hours >= 100) return `${Math.round(hours).toLocaleString("pt-BR")}h`;
  return `${hours.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h`;
}

export function formatHoursLong(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours.toLocaleString("pt-BR")}h ${rest}min` : `${hours.toLocaleString("pt-BR")}h`;
}

export function isPlaying(profile: Profile): boolean {
  return Boolean(profile.currentGameName);
}

export function relativeTime(epochSeconds: number): string {
  const diffMs = Date.now() - epochSeconds * 1000;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return days === 1 ? "ontem" : `há ${days} dias`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? "há 1 mês" : `há ${months} meses`;
  const years = Math.floor(months / 12);
  return years === 1 ? "há 1 ano" : `há ${years} anos`;
}

export function formatDate(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** The game the card defaults to: current game, else most recently played. */
export function featuredGame(dashboard: Dashboard): Game | null {
  const { profile, games } = dashboard;
  if (profile?.currentAppid) {
    const current = games.find((g) => g.appid === profile.currentAppid);
    if (current) return current;
  }
  const recent = [...games]
    .filter((g) => g.playtime2weeks > 0 || g.rtimeLastPlayed)
    .sort(
      (a, b) =>
        (b.rtimeLastPlayed ?? 0) - (a.rtimeLastPlayed ?? 0) ||
        b.playtime2weeks - a.playtime2weeks,
    );
  return recent[0] ?? games[0] ?? null;
}
