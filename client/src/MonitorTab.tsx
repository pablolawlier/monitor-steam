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
import { CapsuleThumb, SectionTitle } from "./ui";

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
  const strip = recent.slice(0, 7);
  const top = games.slice(0, 5);
  const maxTop = top[0]?.playtimeForever ?? 1;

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
        <section className="cut-bottom relative -mx-4 overflow-hidden bg-[#08191d] text-white sm:mx-0">
          {(hero.heroUrl || hero.capsuleUrl) && (
            <img
              src={hero.heroUrl ?? hero.capsuleUrl ?? undefined}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-[#08191d]/70 sm:bg-transparent sm:bg-linear-to-r sm:from-[#08191d]/85 sm:via-[#08191d]/70 sm:via-60% sm:to-transparent" />
          <div className="relative flex min-h-[400px] flex-col justify-end px-4 pb-16 pt-20 sm:min-h-[460px] sm:px-8">
            <p className="text-lg font-semibold">
              {playing ? "Jogando agora" : hero.rtimeLastPlayed ? `Última sessão ${relativeTime(hero.rtimeLastPlayed)}` : "Em destaque"}
            </p>
            <h2 className="mt-1 break-words font-[family-name:var(--display)] text-5xl font-bold leading-[0.95] sm:text-8xl">
              {playing && !heroIsCurrent ? profile.currentGameName : hero.name}
            </h2>
            <p className="mt-4 text-lg">
              <strong className="wide text-2xl font-extrabold text-[var(--you)]">{formatHours(hero.playtimeForever)}</strong> no total
              {hero.playtime2weeks > 0 && <>, {formatHours(hero.playtime2weeks)} nas últimas 2 semanas</>}
              {hero.achievementsTotal !== null && hero.achievementsTotal > 0 && (
                <>, {hero.achievementsUnlocked ?? 0} de {hero.achievementsTotal} conquistas</>
              )}
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onGenerateCard(hero)}
                className="paper h-12 px-6 text-base font-extrabold"
              >
                Gerar card deste jogo
              </button>
              <button
                type="button"
                onClick={() => onOpenGame(hero)}
                className="h-12 rounded-xl border border-[var(--line)] bg-[#08191d]/75 px-5 text-base font-bold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                Detalhes
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Last two weeks: each cover is as wide as its share of the hours */}
      {strip.length > 0 && (
        <section>
          <SectionTitle>{formatHours(minutes2weeks)} nas últimas 2 semanas</SectionTitle>
          <p className="-mt-2 mb-3 text-sm text-[var(--dim)]">Quanto mais larga a capa, mais horas no jogo.</p>
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex min-w-[660px] gap-1.5 pb-1">
            {strip.map((game) => (
              <li key={game.appid} className="min-w-20 basis-0" style={{ flexGrow: game.playtime2weeks }}>
                <button
                  type="button"
                  onClick={() => onOpenGame(game)}
                  title={game.name}
                  aria-label={`Detalhes de ${game.name}, ${formatHours(game.playtime2weeks)} em 2 semanas`}
                  className="group block w-full text-left"
                >
                  <span className="block h-48 overflow-hidden rounded-lg bg-[var(--surface-2)] sm:h-60">
                    {(game.heroUrl ?? game.capsuleUrl) && (
                      <img
                        src={(game.playtime2weeks / minutes2weeks > 0.4 ? game.heroUrl : game.capsuleUrl) ?? game.capsuleUrl ?? undefined}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    )}
                  </span>
                  <span className="wide mt-2 block text-lg font-extrabold leading-tight text-[var(--text)]">{formatHours(game.playtime2weeks)}</span>
                  <span className="block truncate text-sm text-[var(--dim)]">{game.name}</span>
                </button>
              </li>
            ))}
          </ul>
          </div>
          {recent.length > strip.length && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              e mais {recent.length - strip.length} {recent.length - strip.length === 1 ? "jogo" : "jogos"}
            </p>
          )}
        </section>
      )}

      <div className="grid gap-x-12 gap-y-10 xl:grid-cols-2">
        {top.length > 0 && (
          <section className="min-w-0">
            <SectionTitle>Mais jogados</SectionTitle>
            <ol>
              {top.map((game) => (
                <li key={game.appid}>
                  <button
                    type="button"
                    onClick={() => onOpenGame(game)}
                    aria-label={`Detalhes de ${game.name}`}
                    className="flex w-full items-center gap-3 py-2 text-left hover:bg-[var(--surface)]"
                  >
                    <CapsuleThumb game={game} className="h-16 w-11" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-base font-bold text-[var(--text)]">{game.name}</span>
                        <span className="wide text-lg font-extrabold text-[var(--text)]">{formatHours(game.playtimeForever)}</span>
                      </span>
                      <span aria-hidden="true" className="mt-1.5 block h-2 bg-[var(--surface-2)]">
                        <span className="block h-full bg-[var(--you)]" style={{ width: `${Math.max(2, (game.playtimeForever / maxTop) * 100)}%` }} />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-sm text-[var(--dim)]">
              {formatHoursLong(totalMinutes)} somando {games.length} {games.length === 1 ? "jogo" : "jogos"};{" "}
              {games.filter((g) => g.playtimeForever > 0).length} já jogados.
              {deltaMinutes !== null && deltaMinutes > 0 && deltaMinutes <= 1440 ? ` Mais ${formatHours(deltaMinutes)} desde o último registro.` : ""}
            </p>
          </section>
        )}
      {/* History */}
      <section className="min-w-0">
        <SectionTitle>Horas por dia</SectionTitle>
        <div>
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
    </div>
  );
}
