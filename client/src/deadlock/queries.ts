// Consultas do Deadlock. A última cópia boa fica no servidor, então aqui
// basta o cache em memória do React Query.

import { useQuery } from "@tanstack/react-query";
import type {
  BenchmarkResponse, BuildListResponse, BuildStatsResponse, MapResponse, MatchTimelineResponse, NewsItem, PlayerResponse, PulseResponse, RankHeroesResponse, SocialResponse, TrendsResponse,
} from "../../../shared/deadlock";
import {
  DEFAULT_FILTER, getBuildDetail, getDeadlock, getHeroCounters, getHeroMaxFirst, getHeroMeta, getHeroProfile,
  getHeroRoster, getHeroSynergy, getHeroVsItems, type MetaFilter,
} from "../api";
import { useRoute } from "../router";

const MINUTE = 60 * 1000;

function useDl<T>(key: unknown[], queryFn: () => Promise<T>, staleMinutes: number, enabled = true) {
  return useQuery({
    queryKey: ["deadlock", ...key],
    queryFn,
    enabled,
    staleTime: staleMinutes * MINUTE,
    gcTime: 60 * MINUTE,
    refetchOnWindowFocus: false,
  });
}

/** Período e rank mínimo, lidos da URL: um link leva o recorte junto. */
export function useMetaFilter(): MetaFilter {
  const { params } = useRoute();
  const period = params.get("periodo");
  const tier = Number(params.get("rank"));
  return {
    period: period === "30d" || period === "patch" ? period : DEFAULT_FILTER.period,
    tier: [7, 9, 10, 11].includes(tier) ? tier : 0,
  };
}

export const usePlayer = (steamId: string) =>
  useDl(["player", steamId], () => getDeadlock<PlayerResponse>("player", { steamId }), 5);
export const useSocial = (steamId: string) =>
  useDl(["social", steamId], () => getDeadlock<SocialResponse>("social", { steamId }), 60);
export const useMatchTimeline = (steamId: string, matchId: number) =>
  useDl(["match", steamId, matchId], () => getDeadlock<MatchTimelineResponse>("match", { steamId, matchId }), 600);
export const useNews = () => useDl(["news"], () => getDeadlock<{ items: NewsItem[] }>("news"), 30);
export const usePulse = () => useDl(["pulse"], () => getDeadlock<PulseResponse>("pulse"), 10);
export const useMap = () => useDl(["map"], () => getDeadlock<MapResponse>("map"), 720);
export const useTrends = () => useDl(["trends"], () => getDeadlock<TrendsResponse>("trends"), 360);
export const useBenchmark = (heroId: number | null, tier: number) =>
  useDl(
    ["benchmark", heroId, tier],
    () => getDeadlock<BenchmarkResponse>("benchmark", { heroId: heroId ?? 0, tier }),
    360,
    heroId !== null,
  );

export const useRankHeroes = (tier: number, enabled: boolean) =>
  useDl(["rank-heroes", tier], () => getDeadlock<RankHeroesResponse>("rank-heroes", { tier }), 360, enabled);

export const useHeroRoster = (filter: MetaFilter = DEFAULT_FILTER) =>
  useDl(["roster", filter], () => getHeroRoster(filter), 360);
export const useHeroProfile = (heroId: number) =>
  useDl(["profile", heroId], () => getHeroProfile({ heroId }), 720);

export function useHeroMeta(heroId: number) {
  const filter = useMetaFilter();
  return useDl(["meta", heroId, filter], () => getHeroMeta({ heroId, filter }), 360);
}
export function useHeroCounters(heroId: number) {
  const filter = useMetaFilter();
  return useDl(["counters", heroId, filter], () => getHeroCounters({ heroId, filter }), 360);
}
export function useHeroSynergy(heroId: number) {
  const filter = useMetaFilter();
  return useDl(["synergy", heroId, filter], () => getHeroSynergy({ heroId, filter }), 360);
}
export function useHeroMaxFirst(heroId: number) {
  const filter = useMetaFilter();
  return useDl(["max-first", heroId, filter], () => getHeroMaxFirst({ heroId, filter }), 360);
}
export function useHeroVsItems(heroId: number, enemyHeroId: number | null) {
  const filter = useMetaFilter();
  return useDl(
    ["vs-items", heroId, enemyHeroId, filter],
    () => getHeroVsItems({ heroId, enemyHeroId: enemyHeroId ?? 0, filter }),
    360,
    enemyHeroId !== null,
  );
}
export function useBuildList(heroId: number | null, mode: string, duration: string) {
  const filter = useMetaFilter();
  return useDl(["builds", heroId, mode, duration, filter], () => getDeadlock<BuildListResponse>("builds", { heroId: heroId ?? 0, mode, duration, ...filter }), 360, heroId !== null);
}
export function useBuildStats(heroId: number, buildId: number, mode: string, duration: string) {
  const filter = useMetaFilter();
  return useDl(["build-stats", heroId, buildId, mode, duration, filter], () => getDeadlock<BuildStatsResponse>("build-stats", { heroId, buildId, mode, duration, ...filter }), 360);
}
export const useBuildDetail = (heroId: number, buildId: number | null) =>
  useDl(["build", heroId, buildId], () => getBuildDetail({ heroId, buildId: buildId ?? 0 }), 720, buildId !== null);
