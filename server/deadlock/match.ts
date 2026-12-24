// Linha do tempo de uma partida, vista por um jogador dela.

import { deadlockGet, heroCatalog, numField, rowsOf, shopCatalog } from "./client.js";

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

export async function handleMatch(matchId: number, accountId: number): Promise<MatchTimelineResponse> {
  const empty: MatchTimelineResponse = {
    available: false, error: null, matchId, durationS: 0, won: null,
    points: [], kills: [], deaths: [], objectives: [], items: [], players: [],
  };
  try {
    const [raw, shop, heroes] = await Promise.all([
      deadlockGet(`/v1/matches/${matchId}/metadata`),
      shopCatalog(),
      heroCatalog(),
    ]);
    const info = ((raw as { match_info?: unknown }).match_info ?? {}) as Record<string, unknown>;
    const players = rowsOf(info.players);
    const me = players.find((p) => p.account_id === accountId);
    if (!me) return { ...empty, error: "Esse perfil não aparece nessa partida." };
    const heroOf = (p: Record<string, unknown> | undefined): string =>
      heroes.get(numField(p?.hero_id))?.name ?? "um inimigo";
    const bySlot = new Map(players.map((p) => [p.player_slot, p]));

    const soulsAt = (p: Record<string, unknown>, i: number): number => {
      const stats = rowsOf(p.stats);
      return numField(stats[Math.min(i, stats.length - 1)]?.net_worth);
    };
    const points = rowsOf(me.stats).map((s, i) => ({
      t: numField(s.time_stamp_s),
      souls: numField(s.net_worth),
      lead: players.reduce((sum, p) => sum + (p.team === me.team ? 1 : -1) * soulsAt(p, i), 0),
    }));
    const byTime = <T extends { t: number }>(list: T[]): T[] => list.sort((a, b) => a.t - b.t);
    return {
      available: points.length > 0,
      error: points.length > 0 ? null : "Essa partida não tem linha do tempo na API comunitária.",
      matchId,
      durationS: numField(info.duration_s),
      won: typeof info.winning_team === "number" ? info.winning_team === me.team : null,
      points: [{ t: 0, souls: 0, lead: 0 }, ...points.filter((p) => p.t > 0)],
      deaths: byTime(
        rowsOf(me.death_details).map((d) => ({
          t: numField(d.game_time_s),
          hero: heroOf(bySlot.get(d.killer_player_slot)),
        })),
      ),
      kills: byTime(
        players.flatMap((p) =>
          rowsOf(p.death_details)
            .filter((d) => p !== me && d.killer_player_slot === me.player_slot)
            .map((d) => ({ t: numField(d.game_time_s), hero: heroOf(p) })),
        ),
      ),
      // `team` é o dono do objetivo: destruído o do outro time, ponto nosso.
      objectives: byTime(
        rowsOf(info.objectives)
          .filter((o) => numField(o.destroyed_time_s) > 0)
          .map((o) => ({ t: numField(o.destroyed_time_s), mine: o.team !== me.team })),
      ),
      items: byTime(
        rowsOf(me.items).flatMap((i) => {
          const item = shop.get(numField(i.item_id));
          return item
            ? [{ t: numField(i.game_time_s), soldAt: numField(i.sold_time_s) || null, name: item.name, iconUrl: item.iconUrl }]
            : [];
        }),
      ),
      players: players
        .map((p) => ({
          hero: heroOf(p),
          iconUrl: heroes.get(numField(p.hero_id))?.iconUrl ?? null,
          mine: p.team === me.team,
          me: p === me,
          k: numField(p.kills),
          d: numField(p.deaths),
          a: numField(p.assists),
          souls: numField(p.net_worth),
        }))
        .sort((a, b) => b.souls - a.souls),
    };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : "Não consegui abrir essa partida agora." };
  }
}
