import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ApiError,
  getAchievementsHub,
  loadCachedAchievementsHub,
  saveCachedAchievementsHub,
  type AchievementsHubResponse,
  type Dashboard,
  type DashboardGame,
  type HubAchievement,
  type HubGame,
} from "./api";
import { formatPct } from "./format";
import { CapsuleThumb, Icon, ICONS, SectionTitle } from "./ui";

// ---------------------------------------------------------------------------
// Caça-conquistas — hub de conclusão da biblioteca (ideia nº 2 da pesquisa
// de diferenciais). Lê as conquistas dos jogos mais jogados com horas e
// agrega: % de conclusão, jogos perfeitos, "quase lá", conquista mais rara,
// próximas conquistas "fáceis" e pontos de raridade estilo SteamHunters.
//
// Dados: POST /api/steam op "achievements-hub" (GetPlayerAchievements +
// GetSchemaForGame + GetGlobalAchievementPercentagesForApp por jogo).
// Custo: 1 chamada por jogo com conquistas — por isso o hub cobre só os
// top HUB_GAMES jogos mais jogados, com cache agressivo (react-query +
// localStorage, mesmo padrão dos stats de Deadlock).
// ---------------------------------------------------------------------------

const HUB_GAMES = 20;
/** "Quase lá": jogos com pelo menos 80% das conquistas, sem fechar. */
const ALMOST_MIN_PCT = 80;
/** Quantas conquistas "fáceis" sugerir. */
const EASY_NEXT_COUNT = 8;

/** Ordenação da lista de jogos analisados. */
type GameSort = "pct" | "unlocked" | "name";

/**
 * Pontos de raridade por conquista desbloqueada: 100 ÷ % global de
 * desbloqueio, com teto de 500 por conquista (raridade ≤ 0,2%) e mínimo
 * de 1. Ex.: 50% → 2 pts, 10% → 10 pts, 1% → 100 pts, 0,2% → 500 pts.
 * Sem % global, a conquista vale 0 (não dá pra medir a raridade).
 */
export function rarityPoints(globalPct: number | null): number {
  if (globalPct === null) return 0;
  return Math.min(500, Math.max(1, Math.round(100 / Math.max(globalPct, 0.2))));
}

/** 0,37% / 12,5% — duas casas quando é raro (< 1%), uma casa no resto. */
export function formatGlobalPct(pct: number): string {
  return `${pct.toLocaleString("pt-BR", {
    minimumFractionDigits: pct < 1 ? 2 : 1,
    maximumFractionDigits: 2,
  })}%`;
}

function ProgressBar({ pct }: { pct: number }) {
  return (
    <div
      className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]"
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}

function AchIcon({
  achievement,
  size = "h-12 w-12",
}: {
  achievement: HubAchievement;
  size?: string;
}) {
  const url = achievement.achieved ? achievement.iconUrl : achievement.iconGrayUrl ?? achievement.iconUrl;
  if (!url) {
    return (
      <span
        className={`${size} flex shrink-0 items-center justify-center rounded-xl bg-[var(--surface-2)] font-mono text-lg font-bold text-[var(--dim)]`}
        aria-hidden="true"
      >
        {achievement.displayName.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={`Ícone da conquista ${achievement.displayName}`}
      loading="lazy"
      className={`${size} shrink-0 rounded-xl object-cover`}
      onError={(e) => {
        e.currentTarget.style.display = "none";
      }}
    />
  );
}

export interface RarestEntry {
  achievement: HubAchievement;
  gameName: string;
  appid: number;
}

export interface EasyEntry {
  achievement: HubAchievement;
  gameName: string;
  appid: number;
}

/** Um jogo do hub com o nome resolvido pela biblioteca (quando há) e o
 * jogo correspondente do dashboard (para a arte). */
export interface HubGameStats extends HubGame {
  displayName: string;
  game: DashboardGame | null;
}

export interface HubSummary {
  covered: HubGameStats[];
  noData: HubGameStats[];
  totalUnlocked: number;
  totalAchievements: number;
  overallPct: number;
  /** Jogos pedidos ao servidor (cobertura: covered.length de requested). */
  requested: number;
  perfect: HubGameStats[];
  almost: (HubGameStats & { pct: number; missing: number })[];
  rarest: RarestEntry | null;
  easyNext: EasyEntry[];
  rarityPointsTotal: number;
}

/**
 * Deriva o resumo do hub a partir da resposta do servidor + a biblioteca
 * do perfil — as mesmas fórmulas do hub individual, compartilhadas com a
 * comparação de conquistas (`AchievementsCompare.tsx`). Não inventa nada:
 * só jogos cobertos (`!error && total > 0`) entram nas contas; sem jogos
 * cobertos, `overallPct` é 0 mas o valor comparável é `null` (ver a
 * comparação — 0% sem dados não é 0% com dados).
 */
export function deriveHubSummary(
  hub: AchievementsHubResponse,
  dashboardGames: DashboardGame[],
): HubSummary {
  // Nome e arte da biblioteca: o hub devolve "App {appid}" quando o jogo
  // não tem dados de conquistas (o schema falha junto); a biblioteca já
  // tem o nome certo de todos os jogos analisados — os candidatos do hub
  // saem dela. O servidor também resolve o nome via appdetails nas
  // respostas novas; este fallback cobre o cache antigo.
  const dashboardByAppid = new Map(dashboardGames.map((g) => [g.appid, g] as const));
  const withNames: HubGameStats[] = hub.games.map((g) => ({
    ...g,
    displayName: dashboardByAppid.get(g.appid)?.name ?? g.name,
    game: dashboardByAppid.get(g.appid) ?? null,
  }));
  const covered = withNames.filter((g) => !g.error && g.total > 0);
  const noData = withNames.filter((g) => g.error || g.total === 0);
  const totalUnlocked = covered.reduce((sum, g) => sum + g.unlocked, 0);
  const totalAchievements = covered.reduce((sum, g) => sum + g.total, 0);
  const overallPct = totalAchievements > 0 ? (totalUnlocked / totalAchievements) * 100 : 0;

  const perfect = covered.filter((g) => g.unlocked === g.total);

  const almost = covered
    .map((g) => ({
      ...g,
      pct: (g.unlocked / g.total) * 100,
      missing: g.total - g.unlocked,
    }))
    .filter((g) => g.pct >= ALMOST_MIN_PCT && g.pct < 100)
    .sort((a, b) => a.missing - b.missing || b.pct - a.pct);

  let rarest: RarestEntry | null = null;
  let rarityPointsTotal = 0;
  for (const g of covered) {
    for (const a of g.achievements) {
      if (!a.achieved) continue;
      rarityPointsTotal += rarityPoints(a.globalPct);
      if (a.globalPct !== null && (!rarest || a.globalPct < rarest.achievement.globalPct!)) {
        rarest = { achievement: a, gameName: g.displayName, appid: g.appid };
      }
    }
  }

  const almostAppids = new Set(almost.map((g) => g.appid));
  const easyNext: EasyEntry[] = covered
    .filter((g) => almostAppids.has(g.appid))
    .flatMap((g) =>
      g.achievements
        .filter((a) => !a.achieved && a.globalPct !== null)
        .map((a) => ({ achievement: a, gameName: g.displayName, appid: g.appid })),
    )
    .sort((a, b) => (b.achievement.globalPct ?? 0) - (a.achievement.globalPct ?? 0))
    .slice(0, EASY_NEXT_COUNT);

  return {
    covered,
    noData,
    totalUnlocked,
    totalAchievements,
    overallPct,
    requested: hub.requested,
    perfect,
    almost,
    rarest,
    easyNext,
    rarityPointsTotal,
  };
}

export function AchievementHub({
  dashboard,
  steamId,
  apiKey,
  setNotice,
}: {
  dashboard: Dashboard;
  steamId: string;
  apiKey?: string;
  setNotice: (text: string) => void;
}) {
  // Top jogos com horas jogadas — a biblioteca já vem ordenada por horas.
  const candidates = useMemo(
    () => dashboard.games.filter((g) => g.playtimeForever > 0).slice(0, HUB_GAMES),
    [dashboard.games],
  );
  const appids = useMemo(() => candidates.map((g) => g.appid), [candidates]);
  const appidsKey = appids.join(",");

  const hubQuery = useQuery({
    queryKey: ["achievements-hub", steamId, appidsKey],
    queryFn: (): Promise<AchievementsHubResponse> =>
      getAchievementsHub({ steamId, appids, apiKey }),
    enabled: appids.length > 0 && !dashboard.isPrivate,
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
    initialData: () => loadCachedAchievementsHub(steamId)?.hub,
    initialDataUpdatedAt: () => loadCachedAchievementsHub(steamId)?.savedAt ?? 0,
  });

  // Mantém o cache local fresco para a próxima abertura (mesmo padrão
  // dos stats de Deadlock); o guard evita reescrever a cada render.
  const savedHubRef = useRef<number>(0);
  useEffect(() => {
    const hub = hubQuery.data;
    if (!hub) return;
    const stamp = hubQuery.dataUpdatedAt ?? 0;
    if (savedHubRef.current === stamp) return;
    savedHubRef.current = stamp;
    saveCachedAchievementsHub(steamId, hub);
  });

  const stats = useMemo(() => {
    const hub = hubQuery.data;
    if (!hub) return null;
    return deriveHubSummary(hub, dashboard.games);
  }, [hubQuery.data, dashboard.games]);

  const [gameSort, setGameSort] = useState<GameSort>("pct");
  const sortedCovered = useMemo(() => {
    if (!stats) return [];
    const list = stats.covered.map((g) => ({
      ...g,
      pct: (g.unlocked / g.total) * 100,
    }));
    if (gameSort === "unlocked") list.sort((a, b) => b.unlocked - a.unlocked || b.pct - a.pct);
    else if (gameSort === "name")
      list.sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
    else list.sort((a, b) => b.pct - a.pct || b.unlocked - a.unlocked);
    return list;
  }, [stats, gameSort]);

  if (dashboard.isPrivate) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-black leading-tight text-[var(--text)]">Caça-conquistas</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Quanto falta pra zerar sua biblioteca — os jogos mais jogados, as conquistas raras e
            as próximas fáceis.
          </p>
        </div>
        <p
          role="alert"
          className="rounded-2xl bg-amber-500/15 px-4 py-3 text-sm font-semibold text-[var(--amber)]"
        >
          Perfil ou biblioteca não públicos — a Steam não liberou as conquistas deste perfil.
          Deixa o perfil e os &ldquo;Detalhes do jogo&rdquo; públicos nas configurações de
          privacidade da Steam.
        </p>
      </div>
    );
  }

  if (candidates.length === 0) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-black leading-tight text-[var(--text)]">Caça-conquistas</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Quanto falta pra zerar sua biblioteca — os jogos mais jogados, as conquistas raras e
            as próximas fáceis.
          </p>
        </div>
        <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
          Nenhum jogo com horas registradas pra analisar as conquistas ainda.
        </p>
      </div>
    );
  }

  const err = hubQuery.error;
  const loading = hubQuery.isPending && !hubQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black leading-tight text-[var(--text)]">Caça-conquistas</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Quanto falta pra zerar sua biblioteca — os jogos mais jogados, as conquistas raras e
            as próximas fáceis.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void hubQuery.refetch();
            setNotice("Atualizando as conquistas…");
          }}
          disabled={hubQuery.isFetching}
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--surface)] px-3 py-2.5 text-sm font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--surface-2)] disabled:opacity-60"
        >
          <span className={hubQuery.isFetching ? "animate-spin" : ""}>
            <Icon path={ICONS.refresh} className="h-4 w-4" />
          </span>
          Atualizar
        </button>
      </div>

      {loading ? (
        <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
          Lendo as conquistas dos {candidates.length} jogos mais jogados… Na primeira vez pode
          levar alguns segundos.
        </p>
      ) : err instanceof ApiError ? (
        <div className="rounded-3xl bg-[var(--surface)] p-5">
          <p role="alert" className="text-sm font-semibold text-[var(--red)]">
            {err.code === "missing_api_key"
              ? "Falta a chave da API da Steam pra ler as conquistas. Conecta a chave do perfil pra ver o hub."
              : err.message}
          </p>
          <button
            type="button"
            onClick={() => void hubQuery.refetch()}
            className="mt-3 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-extrabold text-[var(--on-accent)] transition-opacity hover:opacity-90"
          >
            Tentar de novo
          </button>
        </div>
      ) : err instanceof Error ? (
        <div className="rounded-3xl bg-[var(--surface)] p-5">
          <p role="alert" className="text-sm font-semibold text-[var(--red)]">
            {err.message}
          </p>
          <button
            type="button"
            onClick={() => void hubQuery.refetch()}
            className="mt-3 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-extrabold text-[var(--on-accent)] transition-opacity hover:opacity-90"
          >
            Tentar de novo
          </button>
        </div>
      ) : stats ? (
        <>
          {/* Resumo */}
          <section aria-label="Resumo das conquistas" className="rounded-3xl bg-[var(--surface)] p-5">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                {/* Percentual em fonte proporcional (Archivo): em mono, a
                    vírgula decimal rende "49, 5%" com espaço largo. */}
                <p className="text-2xl font-bold leading-tight text-[var(--text)]">
                  {formatPct(stats.overallPct / 100)}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
                  de conclusão · {stats.totalUnlocked} de {stats.totalAchievements} conquistas
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold leading-tight text-[var(--text)]">
                  {stats.perfect.length}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
                  {stats.perfect.length === 1 ? "jogo perfeito" : "jogos perfeitos"} (100%) de{" "}
                  {stats.covered.length} analisados
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold leading-tight text-[var(--text)]">
                  {stats.rarityPointsTotal.toLocaleString("pt-BR")}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
                  pontos de raridade (quanto mais rara a conquista, mais pontos)
                </p>
              </div>
              <div>
                <p className="font-mono text-2xl font-bold leading-tight text-[var(--text)]">
                  {stats.almost.length}
                </p>
                <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
                  {stats.almost.length === 1 ? "jogo" : "jogos"} quase lá (≥ {ALMOST_MIN_PCT}%)
                </p>
              </div>
            </div>
            <div className="mt-4">
              <ProgressBar pct={stats.overallPct} />
            </div>
            {stats.covered.length === 0 && (
              <p className="mt-3 text-sm text-[var(--dim)]">
                Não consegui ler as conquistas de nenhum dos jogos analisados — confere se os
                &ldquo;Detalhes do jogo&rdquo; estão públicos nas configurações de privacidade
                da Steam.
              </p>
            )}
          </section>

          {/* Jogos analisados — a lista que faltava: cada jogo com arte,
              desbloqueadas/total e % com barra. Sem dados vão no fim, com
              o nome resolvido e o motivo. */}
          <section aria-label="Jogos analisados" className="rounded-3xl bg-[var(--surface)] p-5">
            <SectionTitle
              right={
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
                  Ordenar
                  <select
                    value={gameSort}
                    onChange={(e) => setGameSort(e.target.value as GameSort)}
                    aria-label="Ordenar jogos por conclusão"
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
                  >
                    <option value="pct">Maior % de conclusão</option>
                    <option value="unlocked">Mais desbloqueadas</option>
                    <option value="name">Nome (A–Z)</option>
                  </select>
                </label>
              }
            >
              Jogos analisados
            </SectionTitle>
            <ul className="space-y-4">
              {sortedCovered.map((g) => (
                <li key={g.appid}>
                  <div className="flex items-center gap-3">
                    {g.game && <CapsuleThumb game={g.game} className="h-14 w-10" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold leading-tight text-[var(--text)]">
                        {g.displayName}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--dim)]">
                        {g.unlocked} de {g.total} {g.total === 1 ? "conquista" : "conquistas"}
                      </p>
                    </div>
                    {g.pct === 100 && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--on-status)]">
                        <Icon path={ICONS.trophy} className="h-3.5 w-3.5" />
                        Perfeito
                      </span>
                    )}
                    {/* Percentual em fonte proporcional (Archivo): em mono, a
                        vírgula decimal rende "49, 5%" com espaço largo. */}
                    <p className="shrink-0 text-lg font-bold text-[var(--text)]">
                      {formatPct(g.pct / 100)}
                    </p>
                  </div>
                  <div className="mt-2">
                    <ProgressBar pct={g.pct} />
                  </div>
                </li>
              ))}
            </ul>
            {stats.noData.length > 0 && (
              <div className="mt-5 border-t border-[var(--border)] pt-4">
                <h3 className="mb-3 text-sm font-extrabold text-[var(--text)]">
                  Sem dados de conquistas ({stats.noData.length})
                </h3>
                <ul className="space-y-3">
                  {stats.noData.map((g) => (
                    <li key={g.appid} className="flex items-center gap-3">
                      {g.game && <CapsuleThumb game={g.game} className="h-14 w-10" />}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold leading-tight text-[var(--text)]">
                          {g.displayName}
                        </p>
                        <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
                          {g.error ?? "Este jogo não tem conquistas na Steam."}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--dim)]">
                        sem dados
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Jogos perfeitos */}
          {stats.perfect.length > 0 && (
            <section aria-label="Jogos perfeitos" className="rounded-3xl bg-[var(--surface)] p-5">
              <SectionTitle
                right={
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--on-status)]">
                    <Icon path={ICONS.trophy} className="h-3.5 w-3.5" />
                    100%
                  </span>
                }
              >
                Jogos perfeitos
              </SectionTitle>
              <ul className="space-y-3">
                {stats.perfect.map((g) => {
                  const game = g.game;
                  return (
                    <li key={g.appid} className="flex items-center gap-3">
                      {game && <CapsuleThumb game={game} className="h-14 w-10" />}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold leading-tight text-[var(--text)]">{g.displayName}</p>
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {g.total} {g.total === 1 ? "conquista" : "conquistas"} · todas desbloqueadas
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Quase lá */}
          {stats.almost.length > 0 && (
            <section aria-label="Jogos quase lá" className="rounded-3xl bg-[var(--surface)] p-5">
              <SectionTitle>Quase lá — falta pouco pra fechar</SectionTitle>
              <ul className="space-y-4">
                {stats.almost.map((g) => {
                  const game = g.game;
                  return (
                    <li key={g.appid}>
                      <div className="flex items-center gap-3">
                        {game && <CapsuleThumb game={game} className="h-14 w-10" />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold leading-tight text-[var(--text)]">{g.displayName}</p>
                          <p className="mt-0.5 text-xs text-[var(--dim)]">
                            faltam {g.missing} de {g.total} · {formatPct(g.pct / 100)}
                          </p>
                        </div>
                        {/* Percentual em fonte proporcional (Archivo): em mono, a
                            vírgula decimal rende "49, 5%" com espaço largo. */}
                        <p className="shrink-0 text-lg font-bold text-[var(--text)]">
                          {formatPct(g.pct / 100)}
                        </p>
                      </div>
                      <div className="mt-2">
                        <ProgressBar pct={g.pct} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Conquista mais rara */}
          {stats.rarest && (
            <section aria-label="Conquista mais rara" className="rounded-3xl bg-[var(--surface)] p-5">
              <SectionTitle>Conquista mais rara da conta</SectionTitle>
              <div className="flex items-start gap-3">
                <AchIcon achievement={stats.rarest.achievement} size="h-16 w-16" />
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold leading-tight text-[var(--text)]">
                    {stats.rarest.achievement.displayName}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">{stats.rarest.gameName}</p>
                  {stats.rarest.achievement.description && (
                    <p className="mt-1 text-sm leading-snug text-[var(--dim)]">
                      {stats.rarest.achievement.description}
                    </p>
                  )}
                  <p className="mt-2 text-sm font-bold text-[var(--text)]">
                    Só {formatGlobalPct(stats.rarest.achievement.globalPct!)} dos jogadores têm
                    essa conquista
                    <span className="ml-2 rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--on-status)]">
                      +{rarityPoints(stats.rarest.achievement.globalPct)} pts
                    </span>
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Próximas fáceis */}
          {stats.easyNext.length > 0 && (
            <section aria-label="Próximas conquistas fáceis" className="rounded-3xl bg-[var(--surface)] p-5">
              <SectionTitle>Próximas fáceis — fecha esses jogos logo</SectionTitle>
              <p className="-mt-1 mb-3 text-sm text-[var(--dim)]">
                Conquistas que muita gente já tem, em jogos que você tá quase zerando — as mais
                fáceis de desbloquear pra fechar o jogo.
              </p>
              <ul className="space-y-3">
                {stats.easyNext.map((e) => (
                  <li key={`${e.appid}-${e.achievement.apiname}`} className="flex items-start gap-3">
                    <AchIcon achievement={e.achievement} />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold leading-tight text-[var(--text)]">
                        {e.achievement.displayName}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--dim)]">{e.gameName}</p>
                      {e.achievement.description && (
                        <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">
                          {e.achievement.description}
                        </p>
                      )}
                      <p className="mt-1 text-xs font-bold text-[var(--text)]">
                        {formatGlobalPct(e.achievement.globalPct!)} dos jogadores já têm
                        <span className="ml-2 text-[var(--dim)]">
                          +{rarityPoints(e.achievement.globalPct)} pts ao desbloquear
                        </span>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {stats.covered.length > 0 &&
            stats.perfect.length === 0 &&
            stats.almost.length === 0 &&
            stats.easyNext.length === 0 && (
              <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
                Nenhum jogo perfeito nem quase lá entre os analisados ainda — desbloqueia mais
                conquistas e volta aqui.
              </p>
            )}

          <p className="text-xs leading-relaxed text-[var(--dim)]">
            Cobertura: os {candidates.length} jogos mais jogados com horas (de{" "}
            {dashboard.games.length} na biblioteca)
            {stats.noData.length > 0 &&
              ` — ${stats.noData.length} sem dados de conquistas: ${stats.noData.map((g) => g.displayName).join(", ")}.`}{" "}
            Os dados vêm da API oficial da Steam e precisam dos &ldquo;Detalhes do jogo&rdquo;
            públicos. Pontos de raridade: 100 ÷ % global de desbloqueio por conquista (teto de
            500 pontos; sem % global, vale 0).
          </p>
        </>
      ) : null}
    </div>
  );
}
