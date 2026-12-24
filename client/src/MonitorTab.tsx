// Monitor: jogo em destaque, resumo do perfil e horas por dia.

import { useMemo } from "react";
import { BarChart } from "./deadlock/charts";
import { hoursPerDay } from "./deadlock/playerStats";
import {
  featuredGame,
  formatHours,
  formatHoursLong,
  isPlaying,
  relativeTime,
  type Dashboard,
  type Game,
} from "./format";
import { CapsuleThumb, Icon, ICONS, SectionTitle } from "./ui";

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
  const daily = useMemo(
    () => (latestSnap ? hoursPerDay(snapshots, 30, latestSnap.day) : []),
    [snapshots, latestSnap],
  );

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
        <SectionTitle>Horas por dia</SectionTitle>
        <div className="rounded-[20px] bg-[var(--surface)] px-4 py-4">
          {daily.some((d) => d.minutes !== null) ? (
            <BarChart
              title="Horas jogadas por dia"
              points={daily.map((d) => ({
                label: d.day.slice(5).split("-").reverse().join("/"),
                value: d.minutes === null ? null : d.minutes / 60,
              }))}
              format={(h) => formatHoursLong(Math.round(h * 60))}
            />
          ) : (
            <p className="text-sm text-[var(--dim)]">
              O gráfico aparece quando houver registros de dois dias seguidos.
            </p>
          )}
          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            Últimos 30 dias. A Steam só informa o total, então o monitor compara um registro por dia. Ele é
            feito quando o app é aberto (ou todo dia, se o servidor tiver chave da Steam); dias sem registro
            ficam vazios.
          </p>
        </div>
      </section>
    </div>
  );
}
