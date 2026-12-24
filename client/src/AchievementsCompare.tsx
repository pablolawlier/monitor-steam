import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueries, useQuery, type Query } from "@tanstack/react-query";
import {
  ApiError,
  getAchievementsHub,
  getDashboard,
  getFriends,
  loadCachedAchievementsHub,
  saveCachedAchievementsHub,
  type AchievementsHubResponse,
  type Dashboard,
  type SteamFriend,
} from "./api";
import type { SteamUser } from "./App";
import {
  deriveHubSummary,
  formatGlobalPct,
  type HubGameStats,
  type HubSummary,
} from "./AchievementHub";
import { formatPct } from "./format";
import { Icon, ICONS, SectionTitle } from "./ui";

// ---------------------------------------------------------------------------
// Comparação nas conquistas — o mesmo conceito da aba Comparar, aplicado
// ao hub "Caça-conquistas": 2–4 perfis (salvos + amigos da Steam) lado a
// lado, com o resumo do hub de cada um e a comparação por jogo.
//
// Contrato: docs/ACHIEVEMENTS-COMPARE-CONTRACT.md (Frente 1, 23/12/2026).
// Fonte de dados: o mesmo getAchievementsHub do hub individual, um query
// por perfil, com o mesmo cache agressivo (react-query 30 min +
// localStorage por steamid) — o hub de cada perfil só é habilitado depois
// do dashboard daquele perfil (top 20 appids próprios). Nenhum endpoint
// novo no servidor; "Próximas fáceis" fica fora (lista por perfil).
// ---------------------------------------------------------------------------

const MAX_COMPARE = 4;
const MIN_COMPARE = 2;
/** Top jogos por horas de cada perfil — a mesma regra do hub individual. */
const HUB_GAMES = 20;

// --- Tabela lado a lado (mesmo formato da aba Comparar) --------------------

/** True for the cells holding the best value — only when at least 2 profiles have one. */
function winners(values: (number | null)[]): boolean[] {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < MIN_COMPARE) return values.map(() => false);
  const max = Math.max(...present);
  return values.map((v) => v !== null && v === max);
}

/** Mesmo que winners(), mas o MENOR valor vence — só para a conquista
 * mais rara (o menor % global é a conquista mais rara entre os perfis). */
function winnersMin(values: (number | null)[]): boolean[] {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < MIN_COMPARE) return values.map(() => false);
  const min = Math.min(...present);
  return values.map((v) => v !== null && v === min);
}

const BEST_BADGE = (
  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--on-status)]">
    <Icon path={ICONS.trophy} className="h-3.5 w-3.5" />
    melhor
  </span>
);

function ValueCell({ children, best }: { children: ReactNode; best?: boolean }) {
  return (
    <div className={best ? "rounded-xl bg-[var(--accent)]/10 px-2 py-1.5 -mx-2" : ""}>
      {children}
      {best ? <span className="block">{BEST_BADGE}</span> : null}
    </div>
  );
}

function MainValue({ children }: { children: ReactNode }) {
  return <p className="font-mono text-xl font-bold leading-tight text-[var(--text)]">{children}</p>;
}

function SubValue({ children }: { children: ReactNode }) {
  return <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">{children}</p>;
}

function InfoCell({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-snug text-[var(--dim)]">{children}</p>;
}

function CompareRow({
  label,
  values,
  cells,
  lowest = false,
}: {
  label: string;
  /** Comparable number per column (null = no value); drives the "melhor" badge. */
  values: (number | null)[];
  cells: ReactNode[];
  /** True when the smallest value wins (rarest achievement row). */
  lowest?: boolean;
}) {
  const win = lowest ? winnersMin(values) : winners(values);
  return (
    <tr className="border-t border-[var(--border)]">
      <th
        scope="row"
        className="w-28 px-3 py-3 text-left align-top text-sm font-bold text-[var(--text)]"
      >
        {label}
      </th>
      {cells.map((cell, i) => (
        <td key={i} className="min-w-36 px-3 py-3 align-top">
          <ValueCell best={win[i]}>{cell}</ValueCell>
        </td>
      ))}
    </tr>
  );
}

function SectionHeader({ label, span }: { label: string; span: number }) {
  return (
    <tr>
      <td
        colSpan={span}
        className="bg-[var(--surface-2)] px-3 py-2.5 text-sm font-extrabold text-[var(--text)]"
      >
        {label}
      </td>
    </tr>
  );
}

// --- Estado de uma coluna (perfil) na comparação ---------------------------

type HubCell =
  | { kind: "loading" }
  | { kind: "no-key"; invalid: boolean }
  | { kind: "private"; text: string }
  | { kind: "error"; message: string; retry: () => void }
  | { kind: "no-games" }
  | { kind: "no-data"; summary: HubSummary }
  | { kind: "ok"; summary: HubSummary };

interface DashboardQueryLike {
  data: Dashboard | undefined;
  error: Error | null;
  isPending: boolean;
}

interface HubQueryLike {
  data: AchievementsHubResponse | undefined;
  error: Error | null;
  isPending: boolean;
  refetch: () => Promise<unknown>;
}

/** What a column shows when the library isn't readable — for a friend,
 * say so in the friend's own terms (visibility from the list). */
function steamPrivateText(
  user: SteamUser | undefined,
  friendBySteamId: Map<string, SteamFriend>,
): string {
  const f = user ? friendBySteamId.get(user.steamId) : undefined;
  if (!f) return "Perfil ou biblioteca não públicos.";
  if (f.visibility === "private") return "Perfil privado.";
  if (f.visibility === "friends-only") return "Perfil só para amigos.";
  return "Biblioteca não pública.";
}

/**
 * Deriva o estado da coluna a partir do dashboard + hub do perfil
 * (contrato, seção 4). Ordem importa: erro de chave e perfil privado
 * vêm antes do hub (o hub nem é habilitado nesses casos); um hub com
 * `covered === 0` vira "sem dados" — nunca 0% comparável.
 */
function hubCellFor(
  dashQ: DashboardQueryLike,
  hubQ: HubQueryLike,
  user: SteamUser,
  friendBySteamId: Map<string, SteamFriend>,
): HubCell {
  const retry = () => {
    void hubQ.refetch();
  };
  if ((dashQ.isPending && !dashQ.data) || (hubQ.isPending && !hubQ.data)) {
    return { kind: "loading" };
  }
  const dashErr = dashQ.error;
  if (dashErr instanceof ApiError) {
    if (dashErr.code === "missing_api_key") return { kind: "no-key", invalid: false };
    if (dashErr.code === "invalid_api_key") return { kind: "no-key", invalid: true };
    return { kind: "error", message: dashErr.message, retry };
  }
  if (dashErr instanceof Error) return { kind: "error", message: dashErr.message, retry };
  const dash = dashQ.data;
  if (!dash) return { kind: "error", message: "Não consegui carregar este perfil.", retry };
  if (dash.isPrivate || !dash.profile) {
    return { kind: "private", text: steamPrivateText(user, friendBySteamId) };
  }
  const candidates = dash.games.filter((g) => g.playtimeForever > 0).slice(0, HUB_GAMES);
  if (candidates.length === 0) return { kind: "no-games" };
  const hubErr = hubQ.error;
  if (hubErr instanceof ApiError) {
    if (hubErr.code === "missing_api_key") return { kind: "no-key", invalid: false };
    if (hubErr.code === "invalid_api_key") return { kind: "no-key", invalid: true };
    return { kind: "error", message: hubErr.message, retry };
  }
  if (hubErr instanceof Error) return { kind: "error", message: hubErr.message, retry };
  const hub = hubQ.data;
  if (!hub) return { kind: "loading" };
  const summary = deriveHubSummary(hub, dash.games);
  if (summary.covered.length === 0) return { kind: "no-data", summary };
  return { kind: "ok", summary };
}

/** Comparable number for a column (null = no value, never zero). */
function hubValue(cell: HubCell, pick: (s: HubSummary) => number | null): number | null {
  return cell.kind === "ok" ? pick(cell.summary) : null;
}

/** O que uma célula mostra quando o perfil não tem resumo comparável. */
function renderHubCell(cell: HubCell, ok: (summary: HubSummary) => ReactNode): ReactNode {
  switch (cell.kind) {
    case "ok":
      return ok(cell.summary);
    case "no-data":
      return <InfoCell>Sem dados de conquistas</InfoCell>;
    case "no-games":
      return (
        <InfoCell>Nenhum jogo com horas registradas pra analisar as conquistas ainda.</InfoCell>
      );
    case "loading":
      return <InfoCell>Carregando…</InfoCell>;
    case "no-key":
      return (
        <InfoCell>
          {cell.invalid
            ? "Chave deste perfil inválida — conecta outra chave pra ver os dados da Steam."
            : "Conecte a chave deste perfil pra ver os dados da Steam."}
        </InfoCell>
      );
    case "private":
      return <InfoCell>{cell.text}</InfoCell>;
    case "error":
      return (
        <span>
          <InfoCell>{cell.message}</InfoCell>
          <button
            type="button"
            onClick={() => cell.retry()}
            className="mt-2 rounded-xl bg-[var(--surface-2)] px-3 py-1.5 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--border)]"
          >
            Tentar de novo
          </button>
        </span>
      );
  }
}

export function AchievementsCompare({
  users,
  activeUser,
  onOpenProfiles,
  setNotice,
}: {
  users: SteamUser[];
  /** The profile whose Steam friends list feeds the friends selector. */
  activeUser: SteamUser;
  onOpenProfiles: () => void;
  setNotice: (text: string) => void;
}) {
  // Pabim + the next saved profile, when there is one (mesmo padrão da
  // aba Comparar).
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const pabim = users.find((u) => u.steamId === "76561199009613828") ?? users[0];
    const others = users.filter((u) => u.id !== pabim?.id);
    return [pabim, others[0]]
      .filter((u): u is SteamUser => Boolean(u))
      .map((u) => u.id);
  });

  // Friends of the active profile, as comparable columns: the same
  // dashboard/hub queries run per friend, with the active profile's key
  // (a friend's public library is readable with any valid key). They are
  // NOT saved profiles — they live only in this view, and a friend who is
  // already a saved profile is not listed twice.
  const friendsQuery = useQuery({
    queryKey: ["friends", activeUser.steamId, Boolean(activeUser.apiKey)],
    queryFn: () =>
      getFriends({ steamId: activeUser.steamId, apiKey: activeUser.apiKey }),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  });

  const { friendUsers, friendBySteamId } = useMemo(() => {
    const list = (friendsQuery.data?.friends ?? []).filter(
      (f) => !users.some((u) => u.steamId === f.steamid),
    );
    return {
      friendUsers: list.map(
        (f): SteamUser => ({
          id: `friend:${f.steamid}`,
          name: f.name,
          steamId: f.steamid,
          apiKey: activeUser.apiKey,
        }),
      ),
      friendBySteamId: new Map<string, SteamFriend>(list.map((f) => [f.steamid, f])),
    };
  }, [friendsQuery.data, users, activeUser.apiKey]);

  /** Saved profiles + friends, in selection order (friends after saved). */
  const comparableUsers = useMemo(
    () => [...users, ...friendUsers],
    [users, friendUsers],
  );

  const [friendSearch, setFriendSearch] = useState("");
  const visibleFriends = useMemo(() => {
    const q = friendSearch.trim().toLowerCase();
    if (!q) return friendUsers;
    return friendUsers.filter((u) => u.name.toLowerCase().includes(q));
  }, [friendUsers, friendSearch]);

  // A removed profile (or a friends list that changed) leaves the selection on its own.
  useEffect(() => {
    setSelectedIds((prev) => {
      const pruned = prev.filter((id) => comparableUsers.some((u) => u.id === id));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [comparableUsers]);

  const selectedUsers = selectedIds
    .map((id) => comparableUsers.find((u) => u.id === id))
    .filter((u): u is SteamUser => Boolean(u));

  // Dashboard por perfil (mesma queryKey do monitor — cache
  // compartilhado, nenhum perfil é buscado duas vezes).
  const dashboardQueries = useQueries({
    queries: selectedUsers.map((u) => ({
      queryKey: ["dashboard", u.steamId],
      queryFn: (): Promise<Dashboard> =>
        getDashboard({ steamId: u.steamId, apiKey: u.apiKey }),
      retry: false,
      refetchInterval: (query: Query<Dashboard, Error>) =>
        query.state.data ? 60 * 1000 : false,
      refetchOnWindowFocus: false,
    })),
  });

  // Hub por perfil, com os top 20 appids PRÓPRIOS de cada um (nunca os
  // do perfil ativo). A query só é habilitada depois do dashboard —
  // sem ele não há como saber os jogos mais jogados do perfil.
  const hubQueries = useQueries({
    queries: selectedUsers.map((u, i) => {
      const dash = dashboardQueries[i]?.data;
      const appids =
        dash && !dash.isPrivate
          ? dash.games
              .filter((g) => g.playtimeForever > 0)
              .slice(0, HUB_GAMES)
              .map((g) => g.appid)
          : [];
      const appidsKey = appids.join(",");
      return {
        queryKey: ["achievements-hub", u.steamId, appidsKey],
        queryFn: (): Promise<AchievementsHubResponse> =>
          getAchievementsHub({ steamId: u.steamId, appids, apiKey: u.apiKey }),
        enabled: appids.length > 0 && !dash?.isPrivate,
        staleTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: false,
        initialData: () => loadCachedAchievementsHub(u.steamId)?.hub,
        initialDataUpdatedAt: () => loadCachedAchievementsHub(u.steamId)?.savedAt ?? 0,
      };
    }),
  });

  // Keep the hub cache fresh per profile for the next load (same as the
  // individual hub); the ref guard avoids rewriting on every render.
  const savedHubRef = useRef<Record<string, number>>({});
  useEffect(() => {
    selectedUsers.forEach((u, i) => {
      const q = hubQueries[i];
      const hub = q?.data;
      if (!hub) return;
      const stamp = q?.dataUpdatedAt ?? 0;
      if (savedHubRef.current[u.steamId] === stamp) return;
      savedHubRef.current[u.steamId] = stamp;
      saveCachedAchievementsHub(u.steamId, hub);
    });
  });

  function toggleUser(id: string) {
    if (selectedIds.includes(id)) {
      if (selectedIds.length <= MIN_COMPARE) {
        setNotice(`Escolhe pelo menos ${MIN_COMPARE} perfis pra comparar.`);
        return;
      }
      setSelectedIds(selectedIds.filter((x) => x !== id));
      return;
    }
    if (selectedIds.length >= MAX_COMPARE) {
      setNotice(`Dá pra comparar até ${MAX_COMPARE} perfis por vez.`);
      return;
    }
    setSelectedIds([...selectedIds, id]);
  }

  const hubCells = selectedUsers.map((u, i) =>
    hubCellFor(
      dashboardQueries[i] ?? { data: undefined, error: null, isPending: true },
      hubQueries[i] ?? {
        data: undefined,
        error: null,
        isPending: true,
        refetch: () => Promise.resolve(undefined),
      },
      u,
      friendBySteamId,
    ),
  );

  /** Name + avatar per column: from the dashboard profile when loaded,
   * else from the friends list (a private friend still shows both). */
  const headerUsers = selectedUsers.map((u, i) => {
    const profile = dashboardQueries[i]?.data?.profile ?? null;
    return {
      id: u.id,
      steamId: u.steamId,
      name: profile?.personaName ?? u.name,
      avatarUrl: profile?.avatarUrl ?? friendBySteamId.get(u.steamId)?.avatar ?? null,
    };
  });

  const anyHubLoading = hubCells.some((c) => c.kind === "loading");
  const fetchingHubs = hubQueries.some((q) => q.isFetching);

  // --- Comparação por jogo: interseção dos jogos cobertos de TODOS os
  // perfis selecionados (contrato, 2.3). Um perfil sem resumo (privado,
  // sem dados, sem chave…) zera a interseção — o estado vazio explica.
  // Ordenação: maior % média de conclusão primeiro, desempate por nome.
  interface CommonGameRow {
    appid: number;
    name: string;
    games: HubGameStats[];
    avgPct: number;
  }
  const commonGames: CommonGameRow[] = (() => {
    if (anyHubLoading) return [];
    const summaries = hubCells.map((c) => (c.kind === "ok" ? c.summary : null));
    if (summaries.some((s) => s === null)) return [];
    const ok = summaries.filter((s): s is HubSummary => s !== null);
    if (ok.length < MIN_COMPARE) return [];
    const first = ok[0];
    if (!first) return [];
    const byAppid = ok.map((s) => new Map(s.covered.map((g) => [g.appid, g] as const)));
    const rows: CommonGameRow[] = [];
    for (const g of first.covered) {
      const per = byAppid.map((m) => m.get(g.appid));
      if (per.some((x) => x === undefined)) continue;
      const games = per.filter((x): x is HubGameStats => x !== undefined);
      if (games.length !== ok.length) continue;
      const avgPct =
        games.reduce((sum, x) => sum + (x.unlocked / x.total) * 100, 0) / games.length;
      rows.push({ appid: g.appid, name: g.displayName, games, avgPct });
    }
    rows.sort((a, b) => b.avgPct - a.avgPct || a.name.localeCompare(b.name, "pt-BR"));
    return rows;
  })();

  const noDataCells = hubCells
    .map((cell, i) => ({ cell, user: selectedUsers[i] }))
    .filter(
      (x): x is { cell: Extract<HubCell, { kind: "no-data" }>; user: SteamUser } =>
        x.cell.kind === "no-data" && x.user !== undefined,
    );

  function refreshAll() {
    hubQueries.forEach((q) => {
      void q.refetch();
    });
    setNotice("Atualizando as conquistas…");
  }

  return (
    <div className="mt-5 space-y-5">
      <section aria-label="Comparar conquistas" className="rounded-3xl bg-[var(--surface)] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-[var(--text)]">
              Comparar conquistas
            </h2>
            <p className="mt-1 text-sm text-[var(--dim)]">
              O hub de conquistas de 2 a 4 perfis lado a lado — % de conclusão, jogos
              perfeitos, pontos de raridade e a conquista mais rara de cada um, mais os jogos
              em comum.
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAll}
            disabled={fetchingHubs || selectedUsers.length < MIN_COMPARE}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--surface-2)] px-3 py-2.5 text-sm font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--border)] disabled:opacity-60"
          >
            <span className={fetchingHubs ? "animate-spin" : ""}>
              <Icon path={ICONS.refresh} className="h-4 w-4" />
            </span>
            Atualizar
          </button>
        </div>
      </section>

      <section aria-label="Escolher perfis" className="rounded-3xl bg-[var(--surface)] p-5">
        <h2 className="text-sm font-extrabold text-[var(--text)]">
          Escolhe de {MIN_COMPARE} a {MAX_COMPARE} perfis
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {users.map((u) => {
            const active = selectedIds.includes(u.id);
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => toggleUser(u.id)}
                aria-pressed={active}
                className={`rounded-full px-4 py-2.5 text-sm font-extrabold transition-colors ${
                  active
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)]"
                }`}
              >
                {u.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenProfiles}
            className="rounded-full bg-[var(--surface-2)] px-4 py-2.5 text-sm font-bold text-[var(--text)] transition-colors hover:bg-[var(--surface)]"
          >
            + Adicionar perfil
          </button>
        </div>
        {users.length < MIN_COMPARE && friendUsers.length === 0 && !friendsQuery.isPending && (
          <p className="mt-3 text-sm text-[var(--dim)]">
            Só há um perfil salvo — adiciona pelo menos mais um pra comparar, ou escolhe um
            amigo da Steam abaixo.
          </p>
        )}
      </section>

      <section aria-label="Meus amigos da Steam" className="rounded-3xl bg-[var(--surface)] p-5">
        <h2 className="text-sm font-extrabold text-[var(--text)]">Meus amigos da Steam</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Amigos de {activeUser.name} na Steam — escolhe até {MAX_COMPARE} perfis no total
          (salvos + amigos) pra comparar na mesma tabela.
        </p>
        {friendsQuery.isPending ? (
          <p className="mt-3 text-sm text-[var(--dim)]">Carregando seus amigos…</p>
        ) : friendsQuery.error ? (
          <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
            {friendsQuery.error instanceof ApiError &&
            (friendsQuery.error.code === "missing_api_key" ||
              friendsQuery.error.code === "invalid_api_key")
              ? "Conecte a chave da Steam do perfil ativo pra ver seus amigos."
              : friendsQuery.error instanceof Error
                ? friendsQuery.error.message
                : "Não consegui carregar seus amigos."}
          </p>
        ) : friendUsers.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--dim)]">Nenhum amigo na Steam pra comparar.</p>
        ) : (
          <>
            {friendUsers.length > 8 && (
              <input
                type="search"
                value={friendSearch}
                onChange={(e) => setFriendSearch(e.target.value)}
                placeholder="Buscar amigo…"
                aria-label="Buscar amigo"
                className="mt-3 w-full max-w-xs rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {visibleFriends.map((u) => {
                const f = friendBySteamId.get(u.steamId);
                const active = selectedIds.includes(u.id);
                const visibilityNote =
                  f?.visibility === "private"
                    ? "Perfil privado — as conquistas dele não aparecem na comparação"
                    : f?.visibility === "friends-only"
                      ? "Perfil só para amigos — as conquistas podem não aparecer"
                      : undefined;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u.id)}
                    aria-pressed={active}
                    title={visibilityNote}
                    className={`flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-sm font-extrabold transition-colors ${
                      active
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    {f?.avatar ? (
                      <img
                        src={f.avatar}
                        alt=""
                        className="h-7 w-7 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] font-mono text-sm font-bold text-[var(--dim)]">
                        {u.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="max-w-40 truncate">{u.name}</span>
                    {f && f.visibility !== "public" && f.visibility !== "unknown" && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                          active
                            ? "bg-black/15 text-[var(--on-accent)]"
                            : "bg-[var(--surface)] text-[var(--dim)]"
                        }`}
                      >
                        {f.visibility === "private" ? "privado" : "só amigos"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {visibleFriends.length === 0 && (
              <p className="mt-3 text-sm text-[var(--dim)]">Nenhum amigo com esse nome.</p>
            )}
            <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
              As conquistas de um amigo só aparecem se o perfil dele deixar: amigo com perfil
              privado mostra &ldquo;perfil privado&rdquo; na tabela, e amigo com os
              &ldquo;Detalhes do jogo&rdquo; não públicos aparece como sem dados. Os amigos
              usam a chave do perfil ativo.
            </p>
          </>
        )}
      </section>

      {selectedUsers.length < MIN_COMPARE ? (
        <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
          Escolhe pelo menos {MIN_COMPARE} perfis acima pra ver a comparação.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-3xl bg-[var(--surface)]">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr>
                  <th className="w-28 px-3 py-4 text-left align-top text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                    Comparar
                  </th>
                  {headerUsers.map((u) => (
                    <th key={u.id} className="min-w-36 px-3 py-4 text-left align-top">
                      <span className="flex items-center gap-2.5">
                        {u.avatarUrl ? (
                          <img
                            src={u.avatarUrl}
                            alt={`Avatar de ${u.name}`}
                            className="h-11 w-11 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-2)] font-mono text-xl font-bold text-[var(--dim)]">
                            {u.name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate font-extrabold text-[var(--text)]">
                            {u.name}
                          </span>
                          <span className="block truncate font-mono text-[11px] text-[var(--dim)]">
                            {u.steamId}
                          </span>
                        </span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <SectionHeader label="Resumo do hub" span={1 + selectedUsers.length} />
                <CompareRow
                  label="Conclusão"
                  values={hubCells.map((c) => hubValue(c, (s) => s.overallPct))}
                  cells={hubCells.map((cell, i) => (
                    <span key={i}>
                      {renderHubCell(cell, (s) => (
                        <>
                          <MainValue>
                            {/* Percentual em fonte proporcional (Archivo): em mono, a
                                vírgula decimal rende "49, 5%" com espaço largo. */}
                            <span className="font-sans">{formatPct(s.overallPct / 100)}</span>
                          </MainValue>
                          <SubValue>
                            {s.totalUnlocked} de {s.totalAchievements} conquistas
                          </SubValue>
                        </>
                      ))}
                    </span>
                  ))}
                />
                <CompareRow
                  label="Jogos perfeitos"
                  values={hubCells.map((c) => hubValue(c, (s) => s.perfect.length))}
                  cells={hubCells.map((cell, i) => (
                    <span key={i}>
                      {renderHubCell(cell, (s) => (
                        <>
                          <MainValue>{s.perfect.length}</MainValue>
                          <SubValue>
                            de {s.covered.length} analisados
                          </SubValue>
                        </>
                      ))}
                    </span>
                  ))}
                />
                <CompareRow
                  label="Quase lá (≥ 80%)"
                  values={hubCells.map((c) => hubValue(c, (s) => s.almost.length))}
                  cells={hubCells.map((cell, i) => (
                    <span key={i}>
                      {renderHubCell(cell, (s) => (
                        <>
                          <MainValue>{s.almost.length}</MainValue>
                          <SubValue>
                            {s.almost.length === 1 ? "jogo quase lá" : "jogos quase lá"}
                          </SubValue>
                        </>
                      ))}
                    </span>
                  ))}
                />
                <CompareRow
                  label="Pontos de raridade"
                  values={hubCells.map((c) => hubValue(c, (s) => s.rarityPointsTotal))}
                  cells={hubCells.map((cell, i) => (
                    <span key={i}>
                      {renderHubCell(cell, (s) => (
                        <>
                          <MainValue>{s.rarityPointsTotal.toLocaleString("pt-BR")}</MainValue>
                          <SubValue>pontos de raridade</SubValue>
                        </>
                      ))}
                    </span>
                  ))}
                />
                <CompareRow
                  label="Conquista mais rara"
                  lowest
                  values={hubCells.map((c) =>
                    hubValue(c, (s) => s.rarest?.achievement.globalPct ?? null),
                  )}
                  cells={hubCells.map((cell, i) => (
                    <span key={i}>
                      {renderHubCell(cell, (s) =>
                        s.rarest ? (
                          <>
                            <span className="block font-bold leading-tight text-[var(--text)]">
                              {s.rarest.achievement.displayName}
                            </span>
                            <SubValue>
                              {s.rarest.gameName} ·{" "}
                              {formatGlobalPct(s.rarest.achievement.globalPct!)} dos jogadores
                              têm
                            </SubValue>
                          </>
                        ) : (
                          <InfoCell>—</InfoCell>
                        ),
                      )}
                    </span>
                  ))}
                />
                <CompareRow
                  label="Jogos analisados"
                  values={hubCells.map(() => null)}
                  cells={hubCells.map((cell, i) => (
                    <span key={i}>
                      {renderHubCell(cell, (s) => (
                        <>
                          <MainValue>
                            {s.covered.length} de {s.requested}
                          </MainValue>
                          <SubValue>jogos com dados</SubValue>
                        </>
                      ))}
                    </span>
                  ))}
                />
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="mb-1 px-1 text-sm font-extrabold text-[var(--text)]">
              Jogos em comum
            </h3>
            <p className="mb-3 px-1 text-sm text-[var(--dim)]">
              Só os jogos com dados de conquistas em todos os perfis selecionados — ordenados
              pela maior % média de conclusão.
            </p>
            {anyHubLoading ? (
              <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
                Carregando as conquistas…
              </p>
            ) : commonGames.length === 0 ? (
              <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
                Nenhum jogo em comum com dados de conquistas entre os perfis selecionados.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-3xl bg-[var(--surface)]">
                <table className="w-full min-w-[560px] border-collapse">
                  <thead>
                    <tr>
                      <th className="w-28 px-3 py-4 text-left align-top text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                        Jogo
                      </th>
                      {headerUsers.map((u) => (
                        <th
                          key={u.id}
                          className="min-w-36 px-3 py-4 text-left align-top font-extrabold text-[var(--text)]"
                        >
                          {u.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {commonGames.map((row) => (
                      <CompareRow
                        key={row.appid}
                        label={row.name}
                        values={row.games.map((g) => (g.unlocked / g.total) * 100)}
                        cells={row.games.map((g, i) => (
                          <span key={i}>
                            <MainValue>
                              {/* Percentual em fonte proporcional (Archivo). */}
                              <span className="font-sans">
                                {formatPct(g.unlocked / g.total)}
                              </span>
                            </MainValue>
                            <SubValue>
                              {g.unlocked} de {g.total}{" "}
                              {g.total === 1 ? "conquista" : "conquistas"}
                            </SubValue>
                          </span>
                        ))}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {noDataCells.length > 0 && (
            <section
              aria-label="Sem dados de conquistas"
              className="rounded-3xl bg-[var(--surface)] p-5"
            >
              <SectionTitle>Sem dados de conquistas</SectionTitle>
              {noDataCells.map(({ cell, user }) => (
                <div key={user.id} className="mb-4 last:mb-0">
                  <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">
                    {user.name} ({cell.summary.noData.length}{" "}
                    {cell.summary.noData.length === 1 ? "jogo" : "jogos"})
                  </h3>
                  <ul className="space-y-2">
                    {cell.summary.noData.map((g) => (
                      <li key={g.appid} className="flex items-start gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--text)]">
                          {g.displayName}
                        </span>
                        <span className="shrink-0 text-right text-xs leading-snug text-[var(--dim)]">
                          {g.error ?? "Este jogo não tem conquistas na Steam."}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      <p className="text-xs leading-relaxed text-[var(--dim)]">
        A comparação cobre só os top 20 jogos por horas de cada perfil — um jogo que dois
        perfis possuem pode ficar fora se estiver fora do top 20 de um deles. Pontos de
        raridade: 100 ÷ % global por conquista desbloqueada (teto de 500 pontos; sem %
        global, 0). Os dados vêm da API oficial da Steam e precisam dos &ldquo;Detalhes do
        jogo&rdquo; públicos.
      </p>
    </div>
  );
}
