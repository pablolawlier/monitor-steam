import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getBuildDetail, getDeadlockStats, getHeroMeta, getMatchCardSounds, loadCachedBuildDetail, loadCachedDeadlockStats, loadCachedHeroMeta, saveCachedBuildDetail, saveCachedDeadlockStats, saveCachedHeroMeta, type BuildDetail, type HeroMeta } from "./api";
import {
  featuredGame,
  formatHours,
  formatHoursLong,
  formatKda,
  formatPct,
  isPlaying,
  recentStreak,
  relativeTime,
  type Dashboard,
  type DeadlockStats,
  type Game,
} from "./format";
import {
  MATCH_CARD_DURATION_MS,
  MATCH_CARD_LOOP_MS,
  MATCH_CARD_SIZES,
  drawMatchCardFrame,
  matchCardVideoSupported,
  prepareMatchCard,
  prepareMatchCardSounds,
  recordMatchCardVideo,
  renderMatchCardPng,
  type MatchCardChip,
  type MatchCardData,
  type MatchCardFormat,
  type MatchCardSounds,
  type PreparedMatchCard,
  type PreparedMatchCardSounds,
} from "./matchCard";
import { CapsuleThumb, Icon, ICONS, Modal, SectionTitle } from "./ui";
import deadlockPosterUrl from "./assets/deadlock-poster.jpg";

// ---------------------------------------------------------------------------
// Monitor tab
// ---------------------------------------------------------------------------

export function MonitorTab({
  dashboard,
  onGenerateCard,
  onOpenGame,
}: {
  dashboard: Dashboard;
  onGenerateCard: (game: Game) => void;
  onOpenGame: (game: Game) => void;
}) {
  const profile = dashboard.profile;
  const games = dashboard.games;
  const hero = featuredGame(dashboard);
  const totalMinutes = games.reduce((sum, g) => sum + g.playtimeForever, 0);
  const minutes2weeks = games.reduce((sum, g) => sum + g.playtime2weeks, 0);
  const recent = useMemo(
    () =>
      games
        .filter((g) => g.playtime2weeks > 0)
        .sort((a, b) => b.playtime2weeks - a.playtime2weeks),
    [games],
  );
  const top = games.slice(0, 5);
  const maxTop = top[0]?.playtimeForever ?? 1;
  const maxRecent = recent[0]?.playtime2weeks ?? 1;

  const snapshots = dashboard.snapshots;
  const latestSnap = snapshots[snapshots.length - 1];
  const prevSnap = snapshots.length >= 2 ? snapshots[snapshots.length - 2] : undefined;
  const deltaMinutes =
    latestSnap && prevSnap ? latestSnap.totalMinutes - prevSnap.totalMinutes : null;
  const maxSnap = Math.max(...snapshots.map((s) => s.totalMinutes), 1);
  const minSnap = Math.min(...snapshots.map((s) => s.totalMinutes), maxSnap);

  if (!profile) return null;
  if (dashboard.isPrivate) {
    return (
      <div className="space-y-8">
        <section className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center">
          <h2 className="text-xl font-black text-[var(--text)]">
            Perfil ou biblioteca não públicos
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--dim)]">
            A Steam não liberou a biblioteca deste perfil: deixa o perfil e os
            &ldquo;Detalhes do jogo&rdquo; públicos em{" "}
            <span className="font-bold text-[var(--text)]">Configurações de privacidade</span>{" "}
            da Steam pra ver as horas e os jogos aqui. Os stats do Deadlock, que vêm da API
            comunitária, continuam disponíveis na aba do card.
          </p>
        </section>
      </div>
    );
  }
  const playing = isPlaying(profile);
  const heroIsCurrent = hero && profile.currentAppid === hero.appid;

  return (
    <div className="space-y-8">
      {/* Hero: current / most recent game */}
      {hero && (
        <section className="relative overflow-hidden rounded-3xl bg-[#0b1220] text-white">
          {hero.heroUrl || hero.capsuleUrl ? (
            <img
              src={hero.heroUrl ?? hero.capsuleUrl ?? undefined}
              alt={`Arte de ${hero.name}`}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b1220] via-[#0b1220]/55 to-transparent" />
          <div className="relative flex min-h-[340px] flex-col justify-end px-5 pb-5 pt-24 sm:min-h-[400px] sm:px-7 sm:pb-7">
            <span
              className={`mb-3 inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider ${
                playing ? "bg-[#a4d007] text-[#14240a]" : "bg-white/15 text-white backdrop-blur"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${playing ? "bg-[#14240a]" : "bg-white/70"}`} />
              {playing
                ? "Jogando agora"
                : hero.rtimeLastPlayed
                  ? `Última sessão ${relativeTime(hero.rtimeLastPlayed)}`
                  : "Em destaque"}
            </span>
            <h2 className="text-4xl font-black leading-none tracking-tight sm:text-5xl">
              {playing && !heroIsCurrent ? profile.currentGameName : hero.name}
            </h2>
            <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="font-mono text-4xl font-bold text-[#e8b34b]">
                  {formatHours(hero.playtimeForever)}
                </p>
                <p className="font-mono text-xs uppercase tracking-wider text-[#b8c8dc]">
                  horas no total
                </p>
              </div>
              {hero.playtime2weeks > 0 && (
                <div>
                  <p className="font-mono text-2xl font-bold text-white">
                    {formatHours(hero.playtime2weeks)}
                  </p>
                  <p className="font-mono text-xs uppercase tracking-wider text-[#b8c8dc]">
                    últimas 2 semanas
                  </p>
                </div>
              )}
              {hero.achievementsTotal !== null && hero.achievementsTotal > 0 && (
                <div>
                  <p className="font-mono text-2xl font-bold text-white">
                    {hero.achievementsUnlocked ?? 0}/{hero.achievementsTotal}
                  </p>
                  <p className="font-mono text-xs uppercase tracking-wider text-[#b8c8dc]">
                    conquistas
                  </p>
                </div>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onGenerateCard(hero)}
                className="flex items-center gap-2 rounded-full bg-[#66c0f4] px-5 py-3 text-sm font-extrabold text-[#08131f] transition-opacity hover:opacity-90"
              >
                <Icon path={ICONS.card} className="h-4.5 w-4.5" />
                Gerar card deste jogo
              </button>
              <button
                type="button"
                onClick={() => onOpenGame(hero)}
                className="rounded-full bg-white/15 px-5 py-3 text-sm font-bold text-white backdrop-blur transition-colors hover:bg-white/25"
              >
                Detalhes
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Stats */}
      <section aria-label="Resumo do perfil">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { value: formatHours(totalMinutes), label: "horas jogadas", sub: formatHoursLong(totalMinutes) },
            { value: String(games.length), label: "jogos na biblioteca", sub: `${games.filter((g) => g.playtimeForever > 0).length} já jogados` },
            { value: formatHours(minutes2weeks), label: "últimas 2 semanas", sub: `${recent.length} ${recent.length === 1 ? "jogo" : "jogos"} no período` },
          ].map((stat, i) => (
            <div
              key={stat.label}
              className={`rounded-[20px] bg-[var(--surface)] px-4 py-4 ${i === 2 ? "col-span-2 sm:col-span-1" : ""}`}
            >
              <p className="font-mono text-3xl font-bold text-[var(--text)]">{stat.value}</p>
              <p className="mt-1 text-sm font-bold text-[var(--text)]">{stat.label}</p>
              <p className="text-sm text-[var(--dim)]">{stat.sub}</p>
            </div>
          ))}
        </div>
        {deltaMinutes !== null && deltaMinutes > 0 && (
          <p className="mt-3 font-mono text-sm font-semibold text-[var(--green)]">
            +{formatHours(deltaMinutes)} desde o último registro diário
          </p>
        )}
      </section>

      {/* Recent */}
      {recent.length > 0 && (
        <section>
          <SectionTitle
            right={
              <span className="font-mono text-sm font-semibold text-[var(--dim)]">
                {formatHours(minutes2weeks)} no total
              </span>
            }
          >
            Jogados nas últimas 2 semanas
          </SectionTitle>
          <div className="overflow-hidden rounded-[20px] bg-[var(--surface)]">
            {recent.map((game, i) => (
              <button
                key={game.appid}
                type="button"
                onClick={() => onOpenGame(game)}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-2)] ${
                  i > 0 ? "border-t border-[var(--border)]" : ""
                }`}
                aria-label={`Detalhes de ${game.name}`}
              >
                <CapsuleThumb game={game} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-[var(--text)]">{game.name}</span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <span
                      className="block h-full rounded-full bg-[var(--green)]"
                      style={{ width: `${Math.max(4, (game.playtime2weeks / maxRecent) * 100)}%` }}
                    />
                  </span>
                  <span className="mt-1 block text-sm text-[var(--dim)]">
                    {formatHours(game.playtimeForever)} no total
                    {game.rtimeLastPlayed ? ` · última vez ${relativeTime(game.rtimeLastPlayed)}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-mono text-xl font-bold text-[var(--text)]">
                    {formatHours(game.playtime2weeks)}
                  </span>
                  <span className="block font-mono text-[11px] uppercase tracking-wide text-[var(--dim)]">
                    2 semanas
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Top games */}
      {top.length > 0 && (
        <section>
          <SectionTitle>Mais jogados de todos os tempos</SectionTitle>
          <div className="space-y-2">
            {top.map((game, i) => (
              <button
                key={game.appid}
                type="button"
                onClick={() => onOpenGame(game)}
                className="flex w-full items-center gap-3 rounded-[20px] bg-[var(--surface)] px-4 py-3 text-left transition-colors hover:bg-[var(--surface-2)]"
                aria-label={`Detalhes de ${game.name}`}
              >
                <span className="w-7 shrink-0 text-center font-mono text-xl font-bold text-[var(--dim)]">
                  {i + 1}
                </span>
                <CapsuleThumb game={game} className="h-14 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-[var(--text)]">{game.name}</span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]">
                    <span
                      className="block h-full rounded-full bg-[var(--amber)]"
                      style={{ width: `${Math.max(3, (game.playtimeForever / maxTop) * 100)}%` }}
                    />
                  </span>
                </span>
                <span className="shrink-0 font-mono text-xl font-bold text-[var(--text)]">
                  {formatHours(game.playtimeForever)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* History */}
      <section>
        <SectionTitle>Histórico de horas</SectionTitle>
        <div className="rounded-[20px] bg-[var(--surface)] px-4 py-4">
          {snapshots.length >= 2 ? (
            <>
              <div className="flex h-28 items-end gap-1.5" aria-hidden="true">
                {snapshots.slice(-30).map((snap) => {
                  const range = Math.max(maxSnap - minSnap, 1);
                  const height = 18 + ((snap.totalMinutes - minSnap) / range) * 82;
                  return (
                    <div
                      key={snap.day}
                      className="min-w-2 flex-1 rounded-t bg-[var(--accent)]"
                      style={{ height: `${height}%` }}
                      title={`${snap.day}: ${formatHours(snap.totalMinutes)}`}
                    />
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between font-mono text-xs text-[var(--dim)]">
                <span>{snapshots[0]?.day.split("-").reverse().join("/")}</span>
                <span>
                  {latestSnap ? `${formatHours(latestSnap.totalMinutes)} hoje` : ""}
                </span>
              </div>
            </>
          ) : (
            <p className="text-sm text-[var(--dim)]">
              O monitor registra um retrato das suas horas por dia. O gráfico aparece a partir do
              segundo dia — e o app atualiza sozinho uma vez por dia.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Deadlock stats (community API — Steam has none for this game)
// ---------------------------------------------------------------------------

export function useDeadlockStats(enabled: boolean, steamId: string) {
  const query = useQuery({
    queryKey: ["deadlock-stats", steamId],
    queryFn: () => getDeadlockStats({ steamId }),
    enabled,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    // Last good stats render instantly; the endpoint refreshes in the background.
    initialData: () => loadCachedDeadlockStats(steamId)?.stats,
    initialDataUpdatedAt: () => loadCachedDeadlockStats(steamId)?.savedAt ?? 0,
  });
  // Keep the cache fresh for the next load.
  useEffect(() => {
    if (query.data) saveCachedDeadlockStats(steamId, query.data);
  }, [query.data, steamId]);
  return query;
}

function formatCount(value: number): string {
  return Math.round(value).toLocaleString("pt-BR");
}

/**
 * Per-hero meta (top builds, most-picked items, ability orders) from the
 * community API's analytics endpoints, aggregated server-side. Analytics
 * refresh daily upstream, so the cache lives a day and the section
 * renders instantly when switching heroes.
 */
export function useHeroMeta(heroId: number) {
  const query = useQuery({
    queryKey: ["hero-meta", heroId],
    queryFn: () => getHeroMeta({ heroId }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    initialData: () => loadCachedHeroMeta(heroId)?.meta,
    initialDataUpdatedAt: () => loadCachedHeroMeta(heroId)?.savedAt ?? 0,
  });
  useEffect(() => {
    if (query.data) saveCachedHeroMeta(heroId, query.data);
  }, [query.data, heroId]);
  return query;
}

/**
 * One community build in detail (items by phase), fetched only while
 * its card is expanded. Builds change rarely, so the cache lives a day
 * and the detail opens instantly on a second tap.
 */
function useBuildDetail(heroId: number, buildId: number | null) {
  const query = useQuery({
    queryKey: ["build-detail", heroId, buildId],
    queryFn: () => getBuildDetail({ heroId, buildId: buildId ?? 0 }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: buildId !== null,
    initialData: () =>
      buildId !== null ? loadCachedBuildDetail(heroId, buildId)?.detail : undefined,
    initialDataUpdatedAt: () =>
      buildId !== null ? loadCachedBuildDetail(heroId, buildId)?.savedAt ?? 0 : 0,
  });
  useEffect(() => {
    if (query.data && buildId !== null) saveCachedBuildDetail(heroId, buildId, query.data);
  }, [query.data, heroId, buildId]);
  return query;
}

/** Copy text to the clipboard, with a textarea fallback for older browsers. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea fallback
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** "2026-10-20 23:46:10" -> "20/10/2026" (date part as the API reports it). */
function formatMatchDate(startTime: string | null): string | null {
  const match = startTime?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

function formatDuration(durationS: number | null): string | null {
  if (!durationS || durationS <= 0) return null;
  const minutes = Math.floor(durationS / 60);
  const seconds = durationS % 60;
  return `${minutes}min ${String(seconds).padStart(2, "0")}s`;
}

export type DeadlockMatch = DeadlockStats["bestMatches"][number];
export type DeadlockHero = DeadlockStats["heroes"][number];

/** Full stat line of one recorded match, with the animated-card action. */
function MatchDetailCard({
  match,
  heroName,
  iconUrl,
  isBest,
  onAnimatedCard,
  onShowBest,
}: {
  match: DeadlockMatch;
  heroName: string;
  iconUrl: string | null;
  /** True when this is the hero's best recorded match (most kills). */
  isBest: boolean;
  onAnimatedCard: () => void;
  /** Jump back to the best match; omitted when already showing it. */
  onShowBest?: () => void;
}) {
  const date = formatMatchDate(match.startTime);
  const duration = formatDuration(match.durationS);
  const patron =
    match.team === "Team0"
      ? "Hidden King · Âmbar"
      : match.team === "Team1"
        ? "Archmother · Safira"
        : null;
  const soulsPerMin =
    match.netWorth !== null && match.durationS && match.durationS > 0
      ? match.netWorth / (match.durationS / 60)
      : null;
  const cells: { label: string; value: string }[] = [
    ...(match.netWorth !== null
      ? [{ label: "Patrimônio", value: formatCount(match.netWorth) }]
      : []),
    ...(soulsPerMin !== null
      ? [{ label: "Patrimônio/min", value: formatCount(soulsPerMin) }]
      : []),
    ...(match.lastHits !== null ? [{ label: "Last hits", value: formatCount(match.lastHits) }] : []),
    ...(match.denies !== null ? [{ label: "Denies", value: formatCount(match.denies) }] : []),
    ...(match.playerLevel !== null
      ? [{ label: "Nível final", value: formatCount(match.playerLevel) }]
      : []),
    ...(match.playerDamage !== null
      ? [{ label: "Dano a heróis", value: formatCount(match.playerDamage) }]
      : []),
    ...(match.damageTaken !== null
      ? [{ label: "Dano recebido", value: formatCount(match.damageTaken) }]
      : []),
    ...(match.healing !== null ? [{ label: "Cura", value: formatCount(match.healing) }] : []),
    ...(match.creepKills !== null
      ? [{ label: "Creeps abatidos", value: formatCount(match.creepKills) }]
      : []),
    ...(match.creepDamage !== null
      ? [{ label: "Dano a creeps", value: formatCount(match.creepDamage) }]
      : []),
    ...(match.bossDamage !== null
      ? [{ label: "Dano a chefes", value: formatCount(match.bossDamage) }]
      : []),
    ...(match.neutralKills !== null
      ? [{ label: "Neutros abatidos", value: formatCount(match.neutralKills) }]
      : []),
    ...(match.headshotKills !== null
      ? [{ label: "Abates headshot", value: formatCount(match.headshotKills) }]
      : []),
  ];
  return (
    <article className="rounded-xl bg-[var(--surface-2)] px-3 py-3">
      <div className="flex items-center gap-3">
        {iconUrl ? (
          <img
            src={iconUrl}
            alt={`Retrato de ${heroName}`}
            className="h-12 w-12 rounded-lg object-cover"
            loading="lazy"
          />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
            {heroName.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-extrabold text-[var(--text)]">
            {heroName}
            {isBest && (
              <span className="rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#241a02]">
                melhor partida
              </span>
            )}
          </p>
          <p className="text-xs text-[var(--dim)]">
            {[date, duration, patron].filter(Boolean).join(" · ")}
          </p>
        </div>
        {match.won !== null && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px] font-bold uppercase ${
              match.won ? "bg-[#a4d007] text-[#14240a]" : "bg-[#e5484d] text-white"
            }`}
          >
            {match.won ? "Vitória" : "Derrota"}
          </span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-mono text-2xl font-bold text-[var(--text)]">
          {match.kills}/{match.deaths}/{match.assists}
        </p>
        <p className="text-xs font-semibold text-[var(--dim)]">
          abates/mortes/assistências · KDA{" "}
          <span className="font-mono font-bold text-[var(--text)]">{formatKda(match.kda)}</span>
        </p>
      </div>
      {cells.length > 0 && (
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          {cells.map((cell) => (
            <div key={cell.label} className="rounded-lg bg-[var(--surface)] px-1.5 py-2">
              <dd className="font-mono text-base font-bold text-[var(--text)]">{cell.value}</dd>
              <dt className="mt-0.5 text-[11px] font-semibold leading-tight text-[var(--dim)]">
                {cell.label}
              </dt>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <p className="mr-auto font-mono text-[11px] text-[var(--dim)]">
          Partida {match.matchId}
        </p>
        {onShowBest && (
          <button
            type="button"
            onClick={onShowBest}
            className="flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold text-[var(--text)] transition-opacity hover:opacity-90"
          >
            <Icon path={ICONS.trophy} className="h-4 w-4 text-[var(--amber)]" />
            Melhor partida
          </button>
        )}
        <button
          type="button"
          onClick={onAnimatedCard}
          className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-extrabold text-[var(--on-accent)] transition-opacity hover:opacity-90"
        >
          <Icon path={ICONS.film} className="h-4 w-4" />
          Card animado
        </button>
      </div>
    </article>
  );
}

/** Stat chips for the animated match card, most telling first. */
function matchCardChips(match: DeadlockMatch): MatchCardChip[] {
  const candidates: (MatchCardChip | null)[] = [
    { label: "KDA", value: match.kda, format: "kda" },
    match.netWorth !== null
      ? { label: "Patrimônio", value: match.netWorth, format: "count" }
      : null,
    match.playerDamage !== null
      ? { label: "Dano a heróis", value: match.playerDamage, format: "count" }
      : null,
    match.lastHits !== null
      ? { label: "Last hits", value: match.lastHits, format: "count" }
      : null,
    match.healing !== null && match.healing > 0
      ? { label: "Cura", value: match.healing, format: "count" }
      : null,
    match.denies !== null ? { label: "Denies", value: match.denies, format: "count" } : null,
    match.playerLevel !== null
      ? { label: "Nível final", value: match.playerLevel, format: "count" }
      : null,
    match.creepKills !== null
      ? { label: "Creeps abatidos", value: match.creepKills, format: "count" }
      : null,
  ];
  return candidates.filter((c): c is MatchCardChip => c !== null).slice(0, 6);
}

// ---------------------------------------------------------------------------
// Generated files (cards)
// ---------------------------------------------------------------------------

type GeneratedFile = {
  blob: Blob;
  file: File;
  url: string;
  name: string;
  kindLabel: string;
  detail: string;
  shareTitle: string;
};

function createGeneratedFile({
  blob,
  name,
  kindLabel,
  detail,
  shareTitle,
}: {
  blob: Blob;
  name: string;
  kindLabel: string;
  detail: string;
  shareTitle: string;
}): GeneratedFile {
  if (blob.size === 0) {
    throw new Error(`O ${kindLabel} gerado veio vazio. Tenta gerar de novo.`);
  }
  return {
    blob,
    file: new File([blob], name, { type: blob.type }),
    url: URL.createObjectURL(blob),
    name,
    kindLabel,
    detail,
    shareTitle,
  };
}

function useGeneratedFile(): [GeneratedFile | null, (next: GeneratedFile | null) => void] {
  const [generated, setGeneratedState] = useState<GeneratedFile | null>(null);
  const generatedRef = useRef<GeneratedFile | null>(null);

  function setGenerated(next: GeneratedFile | null) {
    if (generatedRef.current && generatedRef.current !== next) {
      URL.revokeObjectURL(generatedRef.current.url);
    }
    generatedRef.current = next;
    setGeneratedState(next);
  }

  useEffect(
    () => () => {
      if (generatedRef.current) URL.revokeObjectURL(generatedRef.current.url);
    },
    [],
  );

  return [generated, setGenerated];
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = units[0] ?? "KB";
  for (let i = 1; i < units.length && value >= 1024; i += 1) {
    value /= 1024;
    unit = units[i] ?? unit;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${unit}`;
}

function canShareGeneratedFile(file: File): boolean {
  try {
    return Boolean(navigator.canShare?.({ files: [file] }));
  } catch {
    return false;
  }
}

/**
 * Save/share actions for a file that took time to generate.
 *
 * The file is intentionally saved from a real, visible link tapped by
 * the user after generation. A programmatic click on a detached anchor
 * after a long recording can be ignored by an embedded webview even
 * though the page has no way to know that it failed; keeping the blob
 * URL alive until this panel is replaced also gives the host time to
 * read it.
 */
function GeneratedFileActions({
  generated,
  setNotice,
}: {
  generated: GeneratedFile;
  setNotice: (text: string) => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const canShare = canShareGeneratedFile(generated.file);

  useEffect(() => {
    panelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [generated.url]);

  async function shareGenerated() {
    if (!canShare) {
      setNotice("Compartilhar arquivo não está disponível aqui — usa o botão Salvar.");
      return;
    }
    try {
      await navigator.share({ files: [generated.file], title: generated.shareTitle });
      setNotice("Arquivo enviado para o destino que você escolheu.");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setNotice("Não consegui abrir o compartilhamento — usa o botão Salvar.");
    }
  }

  return (
    <section
      ref={panelRef}
      aria-label={`Arquivo pronto: ${generated.name}`}
      aria-live="polite"
      className="rounded-2xl bg-[var(--surface-2)] p-4"
    >
      <p className="font-extrabold text-[var(--text)]">
        {generated.kindLabel === "vídeo" ? "Vídeo pronto" : "Arquivo pronto"}
      </p>
      <p className="mt-1 text-sm text-[var(--dim)]">{generated.detail}</p>
      <p className="mt-1 break-all font-mono text-xs text-[var(--dim)]">
        {generated.name} · {formatFileSize(generated.blob.size)}
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <a
          href={generated.url}
          download={generated.name}
          onClick={() =>
            setNotice(
              canShare
                ? "Download iniciado. Se o arquivo não aparecer nos Downloads, volta aqui e usa Compartilhar / salvar."
                : "Download iniciado. Mantém esta tela aberta até ele terminar.",
            )
          }
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3.5 font-extrabold text-[var(--on-accent)]"
        >
          <Icon path={ICONS.download} className="h-5 w-5" />
          Salvar {generated.kindLabel}
        </a>
        {canShare && (
          <button
            type="button"
            onClick={() => void shareGenerated()}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--surface)] px-4 py-3.5 font-extrabold text-[var(--text)]"
          >
            <Icon path={ICONS.share} className="h-5 w-5" />
            Compartilhar / salvar
          </button>
        )}
      </div>
    </section>
  );
}

function AnimatedMatchCardModal({
  match,
  hero,
  isBest,
  profile,
  onClose,
  setNotice,
}: {
  match: DeadlockMatch;
  hero: DeadlockHero;
  isBest: boolean;
  profile: { personaName: string; avatarUrl: string | null } | null;
  onClose: () => void;
  setNotice: (text: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [format, setFormat] = useState<MatchCardFormat>("retrato");
  const [busy, setBusy] = useState<"video" | "share" | "png" | null>(null);
  const [progress, setProgress] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [lineVariant, setLineVariant] = useState(0);
  // One playback for animation + sound ("preparing" / "ready" / "playing").
  const [phase, setPhase] = useState<"preparing" | "ready" | "playing">("preparing");
  const videoSupported = matchCardVideoSupported();
  const [generatedFile, setGeneratedFile] = useGeneratedFile();

  // Sounds for this card: patron first, hero reply, theme bed underneath.
  const soundsQuery = useQuery({
    queryKey: ["match-card-sounds", hero.heroId, match.matchId, match.team, lineVariant],
    queryFn: () =>
      getMatchCardSounds({
        heroId: hero.heroId,
        team: match.team,
        matchId: match.matchId,
        variant: lineVariant,
      }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const soundsData = soundsQuery.data ?? null;
  const hasSounds = Boolean(
    soundsData?.heroLineUrl || soundsData?.patronLineUrl || soundsData?.themeUrl,
  );
  const heroLineUrl = soundsData?.heroLineUrl ?? null;
  const patronLineUrl = soundsData?.patronLineUrl ?? null;
  const themeUrl = soundsData?.themeUrl ?? null;
  // Memoized on the URLs so playback only reruns when the sounds change.
  const cardSounds = useMemo<MatchCardSounds | null>(
    () =>
      soundOn && (heroLineUrl || patronLineUrl || themeUrl)
        ? { heroLineUrl, patronLineUrl, themeUrl }
        : null,
    [soundOn, heroLineUrl, patronLineUrl, themeUrl],
  );
  // The animation waits for the sounds; silent only when sound is off or unfetchable.
  const soundsPending = soundOn && soundsQuery.isPending;

  // Primitive profile fields (the parent recreates the object per render).
  const personaName = profile?.personaName ?? "";
  const avatarUrl = profile?.avatarUrl ?? null;
  const data = useMemo<MatchCardData>(() => {
    const patron =
      match.team === "Team0"
        ? "Hidden King · Âmbar"
        : match.team === "Team1"
          ? "Archmother · Safira"
          : null;
    return {
      kicker: isBest ? "Melhor partida · Deadlock" : "Partida de Deadlock",
      heroName: hero.name,
      personaName,
      avatarUrl,
      artUrl: hero.cardUrl ?? hero.iconUrl,
      backgroundUrl: deadlockPosterUrl,
      won: match.won,
      metaLine: [formatMatchDate(match.startTime), formatDuration(match.durationS), patron]
        .filter(Boolean)
        .join(" · "),
      kills: match.kills,
      deaths: match.deaths,
      assists: match.assists,
      chips: matchCardChips(match),
      footer: "Deadlock · API comunitária",
    };
  }, [match, hero, isBest, personaName, avatarUrl]);

  // Unified playback: animation + sound prepared up front, started on
  // the same beat; every reset restarts both from zero.
  const preparedCardRef = useRef<PreparedMatchCard | null>(null);
  const preparedSoundsRef = useRef<PreparedMatchCardSounds | null>(null);
  const playingRef = useRef(false);
  const previewStartRef = useRef(0);
  const previewLoopMsRef = useRef(MATCH_CARD_LOOP_MS);
  const restartTimerRef = useRef(0);
  const generationRef = useRef(0);
  const [cardTick, setCardTick] = useState(0);
  const [soundsTick, setSoundsTick] = useState(0);

  function stopPlayback(nextPhase: "ready" | "preparing") {
    generationRef.current += 1;
    playingRef.current = false;
    window.clearTimeout(restartTimerRef.current);
    preparedSoundsRef.current?.stop();
    setPhase(nextPhase);
  }

  async function startPlayback(autoplay: boolean): Promise<boolean> {
    const generation = ++generationRef.current;
    window.clearTimeout(restartTimerRef.current);
    const sounds = preparedSoundsRef.current;
    let delayMs = 0;
    let totalMs = MATCH_CARD_LOOP_MS;
    if (sounds?.withSound) {
      // Already decoded, so this only schedules: the patron's line
      // and the animation's first frame share the same t=0.
      const started = await sounds.start(autoplay ? 600 : undefined);
      if (generation !== generationRef.current) {
        sounds.stop();
        return false;
      }
      if (!started) {
        // No audio without a tap: hold the finished card as a poster.
        playingRef.current = false;
        setPhase("ready");
        return false;
      }
      delayMs = started.delayMs;
      totalMs = sounds.totalMs;
    }
    previewStartRef.current = performance.now() + delayMs;
    previewLoopMsRef.current = totalMs;
    playingRef.current = true;
    setPhase("playing");
    // Loop as one: when the card ends, sound and animation restart
    // together from the top.
    restartTimerRef.current = window.setTimeout(() => {
      void startPlayback(false);
    }, totalMs + delayMs);
    return true;
  }

  // Prepare the card art once per match/hero.
  useEffect(() => {
    let cancelled = false;
    prepareMatchCard(data).then((prepared) => {
      if (cancelled) return;
      preparedCardRef.current = prepared;
      setCardTick((tick) => tick + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [data]);

  // Prepare the sounds whenever they change; the animation holds still until they're ready.
  useEffect(() => {
    stopPlayback("preparing");
    let cancelled = false;
    let prepared: PreparedMatchCardSounds | null = null;
    if (!soundsPending) {
      prepareMatchCardSounds(cardSounds).then((result) => {
        if (cancelled) {
          result.dispose();
          return;
        }
        prepared = result;
        preparedSoundsRef.current = result;
        setSoundsTick((tick) => tick + 1);
      });
    }
    return () => {
      cancelled = true;
      prepared?.dispose();
      if (preparedSoundsRef.current === prepared) preparedSoundsRef.current = null;
    };
    // stopPlayback only touches refs and setState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardSounds, soundsPending]);

  // Start (or restart) playback once both halves are ready — and on format change, resetting sound with the card.
  const startedForRef = useRef("");
  useEffect(() => {
    if (cardTick === 0 || soundsTick === 0 || soundsPending) return;
    const key = `${cardTick}:${soundsTick}:${format}`;
    if (startedForRef.current === key) return;
    startedForRef.current = key;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stopPlayback("ready");
      return;
    }
    void startPlayback(true);
    // startPlayback/stopPlayback only touch refs and setState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardTick, soundsTick, format, soundsPending]);

  // Stop everything when the modal closes.
  useEffect(() => {
    return () => {
      generationRef.current += 1;
      playingRef.current = false;
      window.clearTimeout(restartTimerRef.current);
      preparedSoundsRef.current?.dispose();
      preparedSoundsRef.current = null;
    };
  }, []);

  // Draw loop: frames follow the sound clock while playing, else the finished card is the poster (rAF + timer watchdog for throttled webviews).
  useEffect(() => {
    const prepared = preparedCardRef.current;
    const canvas = canvasRef.current;
    if (!prepared || !canvas) return;
    if (phase !== "playing") {
      drawMatchCardFrame(canvas, prepared, MATCH_CARD_DURATION_MS);
      return;
    }
    let raf = 0;
    let lastDraw = 0;
    let cancelled = false;
    const draw = (now: number) => {
      lastDraw = now;
      const elapsed = (now - previewStartRef.current) % previewLoopMsRef.current;
      drawMatchCardFrame(
        canvas,
        prepared,
        Math.min(Math.max(elapsed, 0), MATCH_CARD_DURATION_MS),
      );
    };
    const tick = (now: number) => {
      if (cancelled) return;
      draw(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const watchdog = window.setInterval(() => {
      const now = performance.now();
      if (!cancelled && now - lastDraw > 120) draw(now);
    }, 100);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearInterval(watchdog);
    };
  }, [phase, cardTick, format]);

  async function restartPlayback() {
    // One button for the whole card: play it, or reset animation
    // and sound together back to the top.
    const started = await startPlayback(false);
    if (!started) {
      setNotice("Não consegui tocar o som aqui — o vídeo ainda sai com som se der.");
    }
  }

  const fileBase = `partida-${hero.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${match.matchId}`;

  // Unique name per download: MediaStore can show a same-named file's cached duration.
  const videoStamp = () => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  };

  async function generateVideo(mode: "video" | "share") {
    // The finished file is not auto-downloaded (synthetic clicks are
    // ignored by embedded webviews); GeneratedFileActions offers Save/share.
    const wasPlaying = playingRef.current;
    stopPlayback("ready");
    setBusy(mode);
    setProgress(0);
    setGeneratedFile(null);
    try {
      const { blob, ext, withSound, engine, hiddenDuringRecording } =
        await recordMatchCardVideo(data, format, setProgress, cardSounds);
      const generated = createGeneratedFile({
        blob,
        // Unique name per recording: a same-named file can keep the gallery showing the old file's metadata.
        name: `${fileBase}-${videoStamp()}.${ext}`,
        kindLabel: "vídeo",
        detail: `Card animado de ${hero.name} · ${MATCH_CARD_SIZES[format].w}×${MATCH_CARD_SIZES[format].h}${
          withSound
            ? ` · com o patrono ${soundsData?.patronName ?? ""} falando primeiro, a fala de ${hero.name} em seguida${soundsData?.themeUrl ? " e o tema do jogo ao fundo" : ""}`
            : " · sem som"
        }`,
        shareTitle: `${hero.name} — ${match.kills}/${match.deaths}/${match.assists} no Deadlock`,
      });
      setGeneratedFile(generated);
      const hiddenNote =
        engine === "mediarecorder" && hiddenDuringRecording
          ? " A aba ficou oculta durante a gravação e o vídeo pode ter ficado mais curto que o card — gera de novo mantendo a aba aberta."
          : "";
      setNotice(
        (mode === "share" && canShareGeneratedFile(generated.file)
          ? "Vídeo pronto. Toca em Compartilhar / salvar logo abaixo."
          : mode === "share"
            ? "Vídeo pronto. Compartilhar não está disponível aqui — toca em Salvar vídeo logo abaixo."
            : "Vídeo pronto. Toca em Salvar vídeo logo abaixo para baixar.") + hiddenNote,
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não consegui gravar o vídeo do card.");
    } finally {
      setBusy(null);
      if (wasPlaying) void startPlayback(true);
    }
  }

  async function downloadVideo() {
    await generateVideo("video");
  }

  async function shareVideo() {
    await generateVideo("share");
  }

  async function downloadPng() {
    setBusy("png");
    setGeneratedFile(null);
    try {
      const blob = await renderMatchCardPng(data, format);
      const generated = createGeneratedFile({
        blob,
        name: `${fileBase}.png`,
        kindLabel: "PNG",
        detail: `Card de ${hero.name} · frame final da animação · ${MATCH_CARD_SIZES[format].w}×${MATCH_CARD_SIZES[format].h}`,
        shareTitle: `${hero.name} — ${match.kills}/${match.deaths}/${match.assists} no Deadlock`,
      });
      setGeneratedFile(generated);
      setNotice("PNG pronto. Toca em Salvar PNG logo abaixo para baixar.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não consegui gerar o PNG do card.");
    } finally {
      setBusy(null);
    }
  }

  const chipClass = (active: boolean) =>
    `rounded-full px-4 py-2.5 text-sm font-bold transition-colors ${
      active
        ? "bg-[var(--accent)] text-[var(--on-accent)]"
        : "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)]"
    }`;
  const recording = busy === "video" || busy === "share";

  return (
    <Modal title={`Card animado · ${hero.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div
          className={`relative mx-auto w-full ${
            format === "story" ? "max-w-[300px]" : "max-w-[380px]"
          }`}
        >
          <canvas
            ref={canvasRef}
            width={MATCH_CARD_SIZES[format].w}
            height={MATCH_CARD_SIZES[format].h}
            className="block w-full rounded-3xl shadow-2xl"
            role="img"
            aria-label={`Prévia animada do card da partida de ${hero.name}: ${match.kills} abates, ${match.deaths} mortes, ${match.assists} assistências`}
          />
          {phase !== "playing" && (
            <button
              type="button"
              onClick={() => void restartPlayback()}
              disabled={phase === "preparing" || busy !== null}
              aria-label={
                phase === "preparing"
                  ? "Preparando o card animado e o som"
                  : soundOn && hasSounds
                    ? "Reproduzir o card animado com som"
                    : "Reproduzir o card animado"
              }
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-3xl bg-black/35 text-white disabled:opacity-90"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow-2xl">
                <Icon path={ICONS.play} className="h-8 w-8" />
              </span>
              <span className="px-4 text-center text-sm font-extrabold" aria-live="polite">
                {phase === "preparing"
                  ? "Preparando card e som…"
                  : soundOn && hasSounds
                    ? "Reproduzir com som"
                    : "Reproduzir card"}
              </span>
            </button>
          )}
        </div>
        <div>
          <span className="mb-2 block text-sm font-extrabold text-[var(--text)]">Formato</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Formato do card animado">
            {(Object.keys(MATCH_CARD_SIZES) as MatchCardFormat[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFormat(f)}
                aria-pressed={format === f}
                className={chipClass(format === f)}
              >
                {MATCH_CARD_SIZES[f].label}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--surface-2)] px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
              <Icon path={soundOn ? ICONS.volume : ICONS.volumeOff} className="h-5 w-5" />
              Som do card
            </span>
            <button
              type="button"
              onClick={() => setSoundOn((on) => !on)}
              aria-pressed={soundOn}
              className={chipClass(soundOn)}
            >
              {soundOn ? "Ligado" : "Desligado"}
            </button>
          </div>
          <p className="mt-2 text-sm text-[var(--dim)]" aria-live="polite">
            {soundsQuery.isPending
              ? "Preparando o card e o som juntos: fala do patrono, fala do herói e tema do jogo…"
              : hasSounds && soundsData
                ? `Primeiro o patrono ${soundsData.patronName} falando o nome do herói; em seguida, a fala de seleção de ${hero.name}${
                    soundsData.heroLineVariant
                      ? ` (variação ${soundsData.heroLineVariant} de 10, escolhida por esta partida)`
                      : ""
                  }. Durante tudo, o tema do Deadlock toca ao fundo, mais baixo durante as falas. Animação e som são um só: tocam juntos, repetem juntos e reiniciar o card reinicia o som junto.`
                : "Não consegui buscar as falas e o tema agora — o vídeo sai sem som."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void restartPlayback()}
              disabled={phase === "preparing" || busy !== null}
              className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-extrabold text-[var(--on-accent)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <Icon path={phase === "playing" ? ICONS.refresh : ICONS.play} className="h-4 w-4" />
              {phase === "preparing"
                ? "Preparando card e som…"
                : phase === "playing"
                  ? soundOn && hasSounds
                    ? "Reiniciar card e som"
                    : "Reiniciar card"
                  : soundOn && hasSounds
                    ? "Reproduzir card com som"
                    : "Reproduzir card"}
            </button>
            <button
              type="button"
              onClick={() => setLineVariant((v) => (v + 1) % 10)}
              disabled={soundsQuery.isPending || busy !== null}
              className="flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold text-[var(--text)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <Icon path={ICONS.refresh} className="h-4 w-4" />
              Trocar fala do herói
            </button>
          </div>
        </div>
        <p className="text-sm text-[var(--dim)]">
          Só as informações desta partida: arte do herói, resultado, K/D/A e as principais
          estatísticas, numa animação de ~9 segundos. Cada contador tem seu efeito: os abates
          respingam sangue, as mortes racham e destroem o número, e as assistências viram almas
          de espírito subindo em espiral e orbitando o número — quanto maior o número, mais
          forte o efeito.
          {videoSupported
            ? " O vídeo sai em MP4 com a duração certa em qualquer player, com as falas e o tema do jogo mixados na mesma ordem e sincronia da prévia; em navegadores sem WebCodecs ele sai em WebM. O PNG é o frame final, sem som."
            : " Este navegador não grava vídeo do card — dá pra baixar o PNG do frame final."}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={downloadVideo}
            disabled={busy !== null || !videoSupported}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3.5 font-extrabold text-[var(--on-accent)] transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <Icon path={ICONS.film} className="h-5 w-5" />
            {busy === "video"
              ? `Gravando… ${Math.round(progress * 100)}%`
              : "Baixar vídeo"}
          </button>
          <button
            type="button"
            onClick={shareVideo}
            disabled={busy !== null || !videoSupported}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--surface-2)] px-4 py-3.5 font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--surface)] disabled:opacity-60"
          >
            <Icon path={ICONS.share} className="h-5 w-5" />
            {busy === "share" ? `Gravando… ${Math.round(progress * 100)}%` : "Compartilhar"}
          </button>
          <button
            type="button"
            onClick={downloadPng}
            disabled={busy !== null}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--surface-2)] px-4 py-3.5 font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--surface)] disabled:opacity-60"
          >
            <Icon path={ICONS.download} className="h-5 w-5" />
            {busy === "png" ? "Gerando…" : "Baixar PNG"}
          </button>
        </div>
        {recording && (
          <div
            className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-label="Gravando o vídeo do card"
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        )}
        {recording && (
          <p className="text-sm text-[var(--dim)]">
            Mantém esta aba aberta até o vídeo ficar pronto — trocar de aba no meio da
            gravação pode deixar o vídeo mais curto.
          </p>
        )}
        {generatedFile && !recording && (
          <GeneratedFileActions generated={generatedFile} setNotice={setNotice} />
        )}
      </div>
    </Modal>
  );
}

export type MatchSort = "recentes" | "abates" | "kda" | "patrimonio";

type ItemSort = "escolha" | "winrate";

/** Seconds -> "15:36" (average buy time of a meta item). */
export function formatBuyTime(avgBuyTimeS: number | null): string | null {
  if (avgBuyTimeS === null || avgBuyTimeS <= 0) return null;
  const minutes = Math.floor(avgBuyTimeS / 60);
  const seconds = Math.floor(avgBuyTimeS % 60);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function slotLabel(slotType: string | null): string {
  return slotType === "spirit"
    ? "Espírito"
    : slotType === "weapon"
      ? "Arma"
      : slotType === "vitality"
        ? "Vitalidade"
        : "Item";
}

/**
 * Per-hero meta for the selected hero: top builds of the moment, the
 * most-picked items with pick % and win rate (sortable), the most used
 * ability order, and the player's own pick % for the same items next
 * to the meta numbers. Global numbers come from the community API's
 * analytics (tracked matches, current season); the player's own % uses
 * his recorded matches with the hero (all time).
 */
/**
 * Detail of one community build: its id (copyable) and its items,
 * grouped by the author's phases, in buy order.
 *
 * There is no public API to favorite a build inside Deadlock, so the
 * panel is honest about that: the copy-id button plus the hint is the
 * way in — search the id in the hero's in-game build browser and
 * favorite it there in seconds.
 */
export function BuildDetailPanel({
  heroId,
  buildId,
  onClose,
}: {
  heroId: number;
  buildId: number;
  onClose: () => void;
}) {
  const detailQuery = useBuildDetail(heroId, buildId);
  const [copied, setCopied] = useState(false);
  const detail: BuildDetail | undefined = detailQuery.data;

  async function copyId() {
    const ok = await copyText(String(buildId));
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold text-[var(--text)]">
            {detail?.name ?? `Build #${buildId}`}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[var(--dim)]">
            <span>
              ID da build{" "}
              <span className="font-mono text-sm font-bold text-[var(--text)]">
                {buildId}
              </span>
            </span>
            <button
              type="button"
              onClick={copyId}
              className="rounded-[10px] bg-[var(--accent)] px-2.5 py-1 text-xs font-extrabold text-[var(--on-accent)] transition-opacity hover:opacity-90"
            >
              {copied ? "ID copiado!" : "Copiar ID"}
            </button>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar detalhes da build"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text)]"
        >
          <Icon path={ICONS.x} />
        </button>
      </div>

      {detailQuery.isPending && !detail ? (
        <p className="mt-2 text-sm text-[var(--dim)]">Buscando os itens da build…</p>
      ) : !detail?.available ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          {detail?.error ?? "Não consegui buscar os itens dessa build agora."}
        </p>
      ) : (
        <>
          {detail.description && (
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              {detail.description}
            </p>
          )}
          <div className="mt-3 space-y-3">
            {detail.categories.map((category) => (
              <div key={category.name}>
                <p className="text-sm font-extrabold text-[var(--text)]">
                  {category.name}
                  <span className="ml-2 text-xs font-semibold text-[var(--dim)]">
                    {category.items.length}{" "}
                    {category.items.length === 1 ? "item" : "itens"}
                  </span>
                </p>
                {category.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--dim)]">
                    {category.description}
                  </p>
                )}
                <ol className="mt-1.5 flex flex-wrap gap-1.5">
                  {category.items.map((item, i) => (
                    <li
                      key={`${item.itemId}-${i}`}
                      className="flex items-center gap-1.5 rounded-lg bg-[var(--surface-2)] py-1 pl-1 pr-2.5"
                      title={`${i + 1}. ${item.name}${item.kind !== "upgrade" ? " (habilidade)" : ""}${item.tier ? ` · tier ${item.tier}` : ""}`}
                    >
                      <span className="relative shrink-0">
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt={item.name}
                            className="h-7 w-7 rounded-md object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[var(--surface)] font-mono text-[10px] font-bold text-[var(--dim)]">
                            {item.name.slice(0, 1)}
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          className="absolute -left-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 font-mono text-[9px] font-bold text-white"
                        >
                          {i + 1}
                        </span>
                      </span>
                      <span className="text-xs font-bold text-[var(--text)]">
                        {item.name}
                      </span>
                      {item.tier ? (
                        <span className="font-mono text-[10px] font-bold text-[var(--dim)]">
                          T{item.tier}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
          <p className="mt-3 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--dim)]">
            <span className="font-bold text-[var(--text)]">No jogo: </span>
            abra o navegador de builds do herói e pesquise pelo ID{" "}
            <span className="font-mono font-bold text-[var(--text)]">{buildId}</span> —
            é assim que você acha a build e favorita ela lá dentro. O app não consegue
            favoritar dentro do jogo, por isso o ID está aqui pra copiar.
          </p>
        </>
      )}
    </div>
  );
}

function HeroMetaSection({
  hero,
  stats,
}: {
  hero: DeadlockHero;
  stats: DeadlockStats;
}) {
  const metaQuery = useHeroMeta(hero.heroId);
  const [itemSort, setItemSort] = useState<ItemSort>("escolha");
  const [openBuildId, setOpenBuildId] = useState<number | null>(null);
  const meta: HeroMeta | undefined = metaQuery.data;
  // A build aberta pertence ao herói anterior quando o seletor muda.
  useEffect(() => {
    setOpenBuildId(null);
  }, [hero.heroId]);

  // The player's own item counts with this hero, from the same
  // recorded history behind the stats (every shop item).
  const own = useMemo(
    () => stats.heroItems.find((g) => g.heroId === hero.heroId),
    [stats.heroItems, hero.heroId],
  );
  const ownPickRate = (itemId: number): number | null => {
    if (!own || own.matches === 0) return null;
    return (own.items.find((i) => i.itemId === itemId)?.matches ?? 0) / own.matches;
  };

  const sortedItems = useMemo(() => {
    if (!meta) return [];
    const list = [...meta.items];
    if (itemSort === "winrate") list.sort((a, b) => b.winRate - a.winRate);
    else list.sort((a, b) => b.pickRate - a.pickRate);
    return list;
  }, [meta, itemSort]);

  const windowDate = meta?.windowStart
    ? new Date(meta.windowStart).toLocaleDateString("pt-BR")
    : null;

  return (
    <div className="mt-4">
      <h4 className="mb-1 text-sm font-extrabold text-[var(--text)]">
        Builds e itens do meta — {hero.name}
      </h4>
      <p className="mb-2 text-xs text-[var(--dim)]">
        O que o pessoal mais usa com {hero.name} agora: as builds mais jogadas, os itens
        mais escolhidos com a porcentagem de escolha e a ordem de habilidades mais comum.
      </p>
      {metaQuery.isPending && !meta ? (
        <p className="text-sm text-[var(--dim)]">Buscando builds e itens do meta…</p>
      ) : !meta?.available ? (
        <p className="text-sm text-[var(--dim)]">
          {meta?.error ?? "Não consegui buscar os dados do meta desse herói agora."}
        </p>
      ) : (
        <>
          {meta.builds.length > 0 && (
            <div>
              <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
                Builds mais jogadas
              </h5>
              <p className="mb-2 text-xs text-[var(--dim)]">
                Toca numa build pra ver o ID e os itens dela.
              </p>
              <ul className="grid gap-2 lg:grid-cols-2">
                {meta.builds.map((build, i) => {
                  const open = openBuildId === build.buildId;
                  return (
                    <li key={build.buildId}>
                      <button
                        type="button"
                        onClick={() => setOpenBuildId(open ? null : build.buildId)}
                        aria-expanded={open}
                        aria-label={`${open ? "Fechar" : "Ver itens da build"} ${build.name}, ID ${build.buildId}`}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                          open
                            ? "bg-[var(--surface-2)] ring-2 ring-[var(--accent)]"
                            : "bg-[var(--surface-2)] hover:bg-[var(--surface)]"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="shrink-0 font-mono text-xs font-bold text-[var(--dim)]"
                        >
                          #{i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-sm font-bold text-[var(--text)]"
                            title={build.name}
                          >
                            {build.name}
                          </span>
                          <span className="block text-xs text-[var(--dim)]">
                            {formatCount(build.players)} jogadores · {formatCount(build.matches)}{" "}
                            partidas
                          </span>
                        </span>
                        {/* Percentual em fonte proporcional (Archivo): em mono, a
                            vírgula decimal rende "49, 5%" com espaço largo. */}
                        <span className="shrink-0 text-right">
                          <span className="block text-base font-bold text-[var(--text)]">
                            {formatPct(build.winRate)}
                          </span>
                          <span className="block text-[11px] font-semibold text-[var(--dim)]">
                            vitórias
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className="shrink-0 font-mono text-sm font-bold text-[var(--dim)]"
                        >
                          {open ? "▾" : "▸"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {openBuildId !== null && (
                <BuildDetailPanel
                  heroId={hero.heroId}
                  buildId={openBuildId}
                  onClose={() => setOpenBuildId(null)}
                />
              )}
            </div>
          )}

          {meta.items.length > 0 && (
            <div className="mt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-sm font-extrabold text-[var(--text)]">
                  Itens mais escolhidos{" "}
                  <span className="font-semibold text-[var(--dim)]">
                    ({formatCount(meta.heroMatchesTotal)} partidas com {hero.name})
                  </span>
                </h5>
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
                  Ordenar
                  <select
                    value={itemSort}
                    onChange={(e) => setItemSort(e.target.value as ItemSort)}
                    aria-label="Ordenar itens do meta"
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
                  >
                    <option value="escolha">Mais escolhidos</option>
                    <option value="winrate">Maior taxa de vitória</option>
                  </select>
                </label>
              </div>
              <ul className="space-y-1.5">
                {sortedItems.map((item, i) => {
                  const own = ownPickRate(item.itemId);
                  const buyTime = formatBuyTime(item.avgBuyTimeS);
                  return (
                    <li
                      key={item.itemId}
                      className="rounded-xl bg-[var(--surface-2)] px-3 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt={`Ícone de ${item.name}`}
                            className="h-10 w-10 shrink-0 rounded-lg object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
                            {item.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-[var(--text)]">
                            <span className="mr-1.5 font-mono text-xs text-[var(--dim)]">
                              #{i + 1}
                            </span>
                            {item.name}
                          </span>
                          <span className="block text-xs text-[var(--dim)]">
                            {slotLabel(item.slotType)}
                            {item.tier ? ` · tier ${item.tier}` : ""}
                          </span>
                        </span>
                        {/* Percentual em fonte proporcional (Archivo): em mono, a
                            vírgula decimal rende "49, 5%" com espaço largo. */}
                        <span className="shrink-0 text-right">
                          <span className="block text-base font-bold text-[var(--text)]">
                            {formatPct(item.pickRate)}
                          </span>
                          <span className="block text-[11px] font-semibold text-[var(--dim)]">
                            escolha
                          </span>
                        </span>
                      </div>
                      <div
                        aria-hidden="true"
                        className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
                      >
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(item.pickRate * 100, 100)}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-[var(--dim)]">
                        {formatPct(item.winRate)} de vitórias quando comprado
                        {buyTime ? ` · compra média ${buyTime}` : ""} · você:{" "}
                        {own !== null ? formatPct(own) : "—"}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {meta.abilityOrders.length > 0 && (
            <div className="mt-3">
              <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
                Ordem de habilidades mais usada
              </h5>
              <ul className="grid gap-2 lg:grid-cols-2">
                {meta.abilityOrders.map((order, i) => (
                  <li
                    key={i}
                    className="rounded-xl bg-[var(--surface-2)] px-3 py-2.5"
                  >
                    <p className="text-sm font-bold text-[var(--text)]">
                      Abertura:{" "}
                      {order.abilities
                        .slice(0, 3)
                        .map((a) => a.name)
                        .join(" → ")}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
                      {formatCount(order.matches)} partidas · {formatPct(order.winRate)} de
                      vitórias
                    </p>
                    <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5">
                      {order.abilities.map((ability, step) => (
                        <span
                          key={`${ability.itemId}-${step}`}
                          className="relative shrink-0"
                          title={`${step + 1}. ${ability.name}`}
                        >
                          {ability.iconUrl ? (
                            <img
                              src={ability.iconUrl}
                              alt={ability.name}
                              className="h-8 w-8 rounded-lg object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface)] font-mono text-[10px] font-bold text-[var(--dim)]">
                              {step + 1}
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className="absolute -left-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 font-mono text-[9px] font-bold text-white"
                          >
                            {step + 1}
                          </span>
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            Meta da temporada atual
            {windowDate ? ` (desde ${windowDate})` : ""}, da API comunitária do
            Deadlock (deadlock-api.com) — amostra das partidas registradas, atualizada
            diariamente. A % de escolha divide as partidas em que o item foi comprado
            pelo total de partidas com o herói no mesmo período. O seu % é das suas
            partidas registradas com o herói (all time).
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Hero selector + match picker: any played hero's best recorded match
 * (most kills) in full detail, and every other recorded match with
 * that hero selectable from the list.
 */
function MatchExplorer({
  stats,
  profile,
  setNotice,
}: {
  stats: DeadlockStats;
  profile: { personaName: string; avatarUrl: string | null } | null;
  setNotice: (text: string) => void;
}) {
  const [heroId, setHeroId] = useState<number | null>(null);
  const [matchId, setMatchId] = useState<number | null>(null);
  const [sort, setSort] = useState<MatchSort>("recentes");
  const [cardOpen, setCardOpen] = useState(false);

  const hero = stats.heroes.find((h) => h.heroId === heroId) ?? stats.heroes[0];
  const matches = useMemo(
    () =>
      hero
        ? (stats.heroMatches.find((g) => g.heroId === hero.heroId)?.matches ?? [])
        : [],
    [stats.heroMatches, hero],
  );
  const sortedMatches = useMemo(() => {
    const list = [...matches];
    switch (sort) {
      case "abates":
        list.sort((a, b) => b.kills - a.kills || b.kda - a.kda);
        break;
      case "kda":
        list.sort((a, b) => b.kda - a.kda || b.kills - a.kills);
        break;
      case "patrimonio":
        list.sort((a, b) => (b.netWorth ?? 0) - (a.netWorth ?? 0));
        break;
      case "recentes":
        break; // server sends newest first
    }
    return list;
  }, [matches, sort]);

  if (!hero) return null;
  const best = stats.bestMatches.find((m) => m.heroId === hero.heroId) ?? null;
  const selected =
    matches.find((m) => m.matchId === matchId) ?? best ?? matches[0] ?? null;
  const isBest = selected !== null && best !== null && selected.matchId === best.matchId;

  return (
    <div>
      <h4 className="mb-1 text-sm font-extrabold text-[var(--text)]">
        Melhores partidas por herói
      </h4>
      <p className="mb-2 text-xs text-[var(--dim)]">
        Escolhe um herói pra ver a melhor partida dele (mais abates, desempate por KDA e
        patrimônio) com as estatísticas completas — ou seleciona qualquer outra partida da
        lista e gera um card animado só com ela.
      </p>
      <div
        className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
        role="group"
        aria-label="Selecionar herói"
      >
        {stats.heroes.map((h, i) => {
          const active = h.heroId === hero.heroId;
          return (
            <button
              key={h.heroId}
              type="button"
              onClick={() => {
                setHeroId(h.heroId);
                setMatchId(null);
              }}
              aria-pressed={active}
              aria-label={`Ver partidas de ${h.name}, ${h.matches} partidas`}
              className={`flex shrink-0 items-center gap-2 rounded-xl py-2 pl-2 pr-3 text-left transition-colors ${
                active
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)]"
              }`}
            >
              {h.iconUrl ? (
                <img
                  src={h.iconUrl}
                  alt=""
                  className="h-9 w-9 rounded-lg object-cover"
                  loading="lazy"
                />
              ) : (
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-lg font-mono font-bold ${
                    active ? "bg-black/20" : "bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {h.name.slice(0, 1)}
                </span>
              )}
              <span>
                <span className="block whitespace-nowrap text-sm font-extrabold leading-tight">
                  {i < 3 && (
                    <span className="mr-1 font-mono text-[11px] opacity-75">#{i + 1}</span>
                  )}
                  {h.name}
                </span>
                <span
                  className={`block text-[11px] font-semibold leading-tight ${
                    active ? "opacity-80" : "text-[var(--dim)]"
                  }`}
                >
                  {h.matches} partidas
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-xs font-semibold text-[var(--dim)]">
        {hero.name} · {hero.matches} partidas · {formatPct(hero.winRate)} de vitórias · KDA{" "}
        {formatKda(hero.kda)}
      </p>

      {selected ? (
        <div className="mt-2">
          <MatchDetailCard
            match={selected}
            heroName={hero.name}
            iconUrl={hero.iconUrl}
            isBest={isBest}
            onAnimatedCard={() => setCardOpen(true)}
            onShowBest={
              best && !isBest ? () => setMatchId(best.matchId) : undefined
            }
          />
        </div>
      ) : (
        <p className="mt-2 rounded-xl bg-[var(--surface-2)] px-3 py-3 text-sm text-[var(--dim)]">
          A API comunitária não tem partidas registradas com {hero.name} ainda.
        </p>
      )}

      {matches.length > 0 && (
        <div className="mt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h5 className="text-sm font-extrabold text-[var(--text)]">
              Todas as partidas com {hero.name}{" "}
              <span className="font-semibold text-[var(--dim)]">({matches.length})</span>
            </h5>
            <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
              Ordenar
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as MatchSort)}
                aria-label="Ordenar partidas"
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
              >
                <option value="recentes">Mais recentes</option>
                <option value="abates">Mais abates</option>
                <option value="kda">Maior KDA</option>
                <option value="patrimonio">Maior patrimônio</option>
              </select>
            </label>
          </div>
          {matches.length < hero.matches && (
            <p className="mb-2 text-xs text-[var(--dim)]">
              Mostrando as {matches.length} partidas registradas mais recentes de{" "}
              {hero.matches} com {hero.name}.
            </p>
          )}
          <ul className="max-h-80 space-y-1.5 overflow-y-auto pr-0.5">
            {sortedMatches.map((match) => {
              const active = selected?.matchId === match.matchId;
              const matchIsBest = best?.matchId === match.matchId;
              const date = formatMatchDate(match.startTime);
              return (
                <li key={match.matchId}>
                  <button
                    type="button"
                    onClick={() => setMatchId(match.matchId)}
                    aria-pressed={active}
                    aria-label={`Selecionar partida de ${date ?? "data desconhecida"} com ${hero.name}: ${match.kills} abates, ${match.deaths} mortes, ${match.assists} assistências${matchIsBest ? ", a melhor partida" : ""}`}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active
                        ? "bg-[var(--surface-2)] ring-2 ring-[var(--accent)]"
                        : "bg-[var(--surface-2)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    {match.won !== null ? (
                      <span
                        aria-hidden="true"
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                          match.won
                            ? "bg-[#a4d007] text-[#14240a]"
                            : "bg-[#e5484d] text-white"
                        }`}
                      >
                        {match.won ? "V" : "D"}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-xs font-extrabold text-[var(--dim)]"
                      >
                        –
                      </span>
                    )}
                    <span className="shrink-0 font-mono text-xs font-semibold text-[var(--dim)]">
                      {date ?? "sem data"}
                    </span>
                    <span className="shrink-0 font-mono text-base font-bold text-[var(--text)]">
                      {match.kills}/{match.deaths}/{match.assists}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-2 text-xs font-semibold text-[var(--dim)]">
                      {match.netWorth !== null && (
                        <span className="hidden font-mono min-[420px]:inline">
                          {formatCount(match.netWorth)} almas
                        </span>
                      )}
                      {matchIsBest && (
                        <span className="flex items-center gap-1 font-mono text-[11px] font-bold uppercase text-[var(--amber)]">
                          <Icon path={ICONS.trophy} className="h-4 w-4" />
                          melhor
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <HeroMetaSection hero={hero} stats={stats} />

      {cardOpen && selected && (
        <AnimatedMatchCardModal
          match={selected}
          hero={hero}
          isBest={isBest}
          profile={profile}
          onClose={() => setCardOpen(false)}
          setNotice={setNotice}
        />
      )}
    </div>
  );
}

function DeadlockConnectTutorial({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <div className="rounded-xl bg-[var(--surface-2)]">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left"
      >
        <span className="text-sm font-extrabold text-[var(--text)]">
          Como conectar na API comunitária
        </span>
        <span aria-hidden="true" className="font-mono text-sm font-bold text-[var(--dim)]">
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3 text-sm leading-relaxed text-[var(--dim)]">
          <p>
            <span className="font-bold text-[var(--text)]">O que é a API comunitária. </span>
            A API comunitária do Deadlock (deadlock-api.com) é gratuita, não precisa de
            chave e é mantida pela comunidade. Todos os números de Deadlock deste app —
            partidas, vitórias, KDA, heróis, itens e forma recente — vêm de lá.
          </p>
          <p>
            <span className="font-bold text-[var(--text)]">Por que faltam partidas. </span>
            A API só conhece as partidas que alguém envia pela ferramenta
            deadlock-api-ingest ou que os bots dela encontram sozinhos. Sem a ferramenta
            rodando no seu PC, as partidas podem não aparecer aqui. Por exemplo: as
            partidas de 16/12/2026 do Pabim nunca apareceram na API, porque o status de
            ingestão dele estava desligado (active: false).
          </p>
          <div>
            <p className="font-bold text-[var(--text)]">Como conectar.</p>
            <ol className="mt-1 list-decimal space-y-1.5 pl-5">
              <li>
                Abra a página oficial da ferramenta:{" "}
                <a
                  href="https://deadlock-api.com/ingest-cache"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-[var(--accent)] underline"
                >
                  deadlock-api.com/ingest-cache
                </a>
              </li>
              <li>
                Baixe e instale o deadlock-api-ingest no seu PC. A página tem instalador
                para Windows, macOS e Linux — ele inicia junto com o computador e fica
                rodando em segundo plano.
              </li>
              <li>
                Jogue Deadlock normalmente: cada partida é enviada assim que você joga.
              </li>
              <li>
                Deixe a ferramenta rodando: ela também envia as partidas antigas que ainda
                estão no cache da Steam, até 40 por dia — o histórico vai se completando
                aos poucos, e as partidas novas passam a aparecer aqui.
              </li>
            </ol>
          </div>
          <p>
            <span className="font-bold text-[var(--text)]">Sem instalar nada. </span>
            Dá para aguardar os bots da API encontrarem as partidas sozinhos, mas pode
            demorar — e partidas antigas podem nunca aparecer. Outra opção é colar os
            IDs das partidas manualmente na interface da API, se ela permitir.
          </p>
        </div>
      )}
    </div>
  );
}

export function DeadlockSection({
  stats,
  pending,
  showMatchExplorer = false,
  showConnectTutorial = true,
  profile = null,
  setNotice,
}: {
  stats?: DeadlockStats;
  pending: boolean;
  /** Match explorer lives in the game monitor detail, not the card tab. */
  showMatchExplorer?: boolean;
  /** Tutorial "Como conectar" — hidden in the game detail modal, where space is tight. */
  showConnectTutorial?: boolean;
  profile?: { personaName: string; avatarUrl: string | null } | null;
  setNotice: (text: string) => void;
}) {
  const [tutorialOpen, setTutorialOpen] = useState(false);
  if (pending) {
    return <p className="text-sm text-[var(--dim)]">Buscando stats do Deadlock…</p>;
  }
  if (!stats?.available) {
    return (
      <p className="text-sm text-[var(--dim)]">
        {stats?.error ?? "Não consegui buscar os stats do Deadlock agora."}
      </p>
    );
  }
  const favorite = stats.heroes[0];
  const recentForm = stats.recentForm;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { value: formatPct(stats.winRate), label: "de vitórias", pct: true },
          { value: String(stats.matches), label: "partidas", pct: false },
          { value: formatKda(stats.kda), label: "KDA", pct: false },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl bg-[var(--surface-2)] px-2 py-3">
            {/* Percentuais em fonte proporcional (Archivo): em mono, a
                vírgula decimal rende "49, 5%" com espaço largo. */}
            <p
              className={`${stat.pct ? "" : "font-mono "}text-xl font-bold text-[var(--text)]`}
            >
              {stat.value}
            </p>
            <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">{stat.label}</p>
          </div>
        ))}
      </div>
      <p className="font-mono text-sm text-[var(--dim)]">
        {stats.wins} vitórias · {stats.kills} abates · {stats.deaths} mortes · {stats.assists}{" "}
        assistências
      </p>
      {recentForm && (
        <div className="rounded-xl bg-[var(--surface-2)] px-3 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <h4 className="text-sm font-extrabold text-[var(--text)]">
              Forma recente{" "}
              <span className="font-semibold text-[var(--dim)]">
                · últimas {recentForm.matches} partidas
              </span>
            </h4>
            {/* Percentual em fonte proporcional (Archivo): em mono, a
                vírgula decimal rende "49, 5%" com espaço largo. */}
            <p
              className="shrink-0 text-2xl font-bold"
              style={{
                color:
                  recentForm.wins * 2 >= recentForm.matches ? "#7fb800" : "#e5484d",
              }}
            >
              {formatPct(recentForm.wins / recentForm.matches)}
            </p>
          </div>
          <div
            className="mt-2 flex items-center justify-between"
            role="img"
            aria-label={`Sequência das últimas ${recentForm.matches} partidas, da mais antiga pra mais recente: ${recentForm.results
              .map((won) => (won ? "vitória" : "derrota"))
              .join(", ")}`}
          >
            {recentForm.results.map((won, i) => (
              <span
                key={i}
                aria-hidden="true"
                title={i === recentForm.results.length - 1 ? "Partida mais recente" : undefined}
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold ${
                  won ? "bg-[#a4d007] text-[#14240a]" : "bg-[#e5484d] text-white"
                } ${i === recentForm.results.length - 1 ? "ring-2 ring-[var(--dim)] ring-offset-2 ring-offset-[var(--surface-2)]" : ""}`}
              >
                {won ? "V" : "D"}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs font-semibold text-[var(--dim)]">
            {(() => {
              const streak = recentStreak(recentForm.results);
              const diffPp =
                (recentForm.wins / recentForm.matches - stats.winRate) * 100;
              const diffText =
                Math.abs(diffPp) < 0.05
                  ? `igual ao all time (${formatPct(stats.winRate)})`
                  : `${diffPp > 0 ? "+" : "−"}${Math.abs(diffPp).toLocaleString("pt-BR", {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })} p.p. vs all time (${formatPct(stats.winRate)})`;
              const streakText =
                streak && streak.count >= 2
                  ? `${streak.count} ${streak.kind === "win" ? "vitórias" : "derrotas"} seguidas · `
                  : "";
              return `${recentForm.wins}V – ${recentForm.matches - recentForm.wins}D · ${streakText}${diffText} · da mais antiga pra mais recente`;
            })()}
          </p>
        </div>
      )}
      {stats.partial && (
        <p role="status" className="rounded-xl bg-[var(--surface-2)] px-3 py-3 text-sm font-semibold text-[var(--text)]">
          O histórico de partidas não carregou agora. Forma recente, itens, patronos e
          partidas por herói voltam quando a API comunitária responder.
        </p>
      )}
      {showMatchExplorer && !stats.partial && stats.heroes.length > 0 && (
        <MatchExplorer stats={stats} profile={profile} setNotice={setNotice} />
      )}
      <div className="grid gap-4 lg:grid-cols-2">
      {favorite && (
        <div>
          <h4 className="mb-2 text-sm font-extrabold text-[var(--text)]">Heróis mais jogados</h4>
          <ul className="space-y-2">
            {stats.heroes.slice(0, 5).map((hero, i) => (
              <li key={hero.heroId} className="flex items-center gap-3">
                {hero.iconUrl ? (
                  <img
                    src={hero.iconUrl}
                    alt={`Retrato de ${hero.name}`}
                    className="h-11 w-11 rounded-lg object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--surface-2)] font-mono font-bold text-[var(--dim)]">
                    {hero.name.slice(0, 1)}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-[var(--text)]">
                    {hero.name}
                    {i === 0 && (
                      <span className="ml-2 rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#241a02]">
                        favorito
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-[var(--dim)]">
                    {hero.matches} partidas · {formatPct(hero.winRate)} de vitórias · KDA{" "}
                    {formatKda(hero.kda)}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-sm font-bold text-[var(--text)]">
                  {hero.matches}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {stats.items.length > 0 && (
        <div>
          <h4 className="mb-2 text-sm font-extrabold text-[var(--text)]">
            Itens mais comprados · all time
            {stats.itemsMatchesCovered > 0 &&
              ` (${stats.itemsMatchesCovered} partidas registradas)`}
          </h4>
          <ul className="space-y-2">
            {stats.items.map((item, i) => (
              <li key={item.itemId} className="flex items-center gap-3">
                {item.iconUrl ? (
                  <img
                    src={item.iconUrl}
                    alt={`Ícone de ${item.name}`}
                    className="h-11 w-11 rounded-lg object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--surface-2)] font-mono font-bold text-[var(--dim)]">
                    {item.name.slice(0, 1)}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-[var(--text)]">
                    <span className="mr-1.5 font-mono text-xs text-[var(--dim)]">#{i + 1}</span>
                    {item.name}
                  </span>
                  <span className="block text-xs text-[var(--dim)]">
                    {item.slotType === "spirit"
                      ? "Espírito"
                      : item.slotType === "weapon"
                        ? "Arma"
                        : item.slotType === "vitality"
                          ? "Vitalidade"
                          : "Item"}
                    {item.tier ? ` · tier ${item.tier}` : ""}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-sm font-bold text-[var(--text)]">
                  {item.matches}/{stats.itemsMatchesCovered}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
      {stats.patrons && (
        <div>
          <h4 className="mb-2 text-sm font-extrabold text-[var(--text)]">
            Vitórias por patrono · all time
          </h4>
          <div className="grid grid-cols-2 gap-2">
            {[
              { ...stats.patrons.hiddenKing, name: "Hidden King", side: "Âmbar", color: "#d98a1f" },
              { ...stats.patrons.archmother, name: "Archmother", side: "Safira", color: "#3d8fd1" },
            ].map((patron) => (
              <div key={patron.name} className="rounded-xl bg-[var(--surface-2)] px-3 py-3">
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-bold text-[var(--text)]">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: patron.color }}
                  />
                  {patron.name}
                  <span className="font-semibold text-[var(--dim)]">· {patron.side}</span>
                </p>
                {/* Percentual em fonte proporcional (Archivo): em mono, a
                    vírgula decimal rende "49, 5%" com espaço largo. */}
                <p
                  className="mt-1 text-2xl font-bold"
                  style={{ color: patron.color }}
                >
                  {formatPct(patron.matches > 0 ? patron.wins / patron.matches : 0)}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
                  {patron.wins} de {patron.matches} partidas
                </p>
                <div
                  aria-hidden="true"
                  className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${patron.matches > 0 ? (patron.wins / patron.matches) * 100 : 0}%`,
                      backgroundColor: patron.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <p className="text-xs leading-relaxed text-[var(--dim)]">
        O Deadlock não tem conquistas nem estatísticas na Steam. Estes números vêm da API
        comunitária do Deadlock (deadlock-api.com) e cobrem as partidas registradas por lá —
        podem não incluir todas as suas horas de jogo. Só entra o modo normal: Street Brawl fica
        de fora de todos os números. Os itens e os patronos contam todo esse
        histórico registrado (all time); os itens são só de loja (habilidades ficam de fora), e
        cada lado do mapa é um patrono: Hidden King no Âmbar, Archmother no Safira. A forma
        recente cobre as últimas partidas registradas com resultado conhecido.
        {showMatchExplorer
          ? " As partidas por herói vêm desse mesmo histórico registrado: a melhor de cada herói é a de mais abates, e qualquer outra pode ser selecionada na lista."
          : ""}
        {stats.error && !stats.partial ? ` Última tentativa de atualizar falhou: ${stats.error}` : ""}{" "}
        {showConnectTutorial && (
          <button
            type="button"
            onClick={() => setTutorialOpen(true)}
            className="font-bold text-[var(--accent)] underline"
          >
            Faltando partidas? Veja como conectar na API comunitária.
          </button>
        )}
      </p>
      {showConnectTutorial && (
        <DeadlockConnectTutorial open={tutorialOpen} onOpenChange={setTutorialOpen} />
      )}
    </div>
  );
}
