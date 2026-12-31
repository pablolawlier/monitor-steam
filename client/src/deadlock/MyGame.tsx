// Meu jogo: evolução, hábitos, comparação com o próprio nível, partidas e companhia.

import { newsTitle } from "./patchNotes";
import { lazy, Suspense, useMemo, useState } from "react";
import type { PlayerMatch, PlayerResponse } from "../../../shared/deadlock";
import { DeadlockSection, useDeadlockStats } from "../DeadlockViews";
import { setParams, useRoute } from "../router";
import { formatKda } from "../format";
import { LineChart, type ChartPoint } from "./charts";
import {
  bestStreak, byHero, byWeek, compareToRuler, filterMatches, rankPercentile, rankPosition, summarize, winRateRange,
  type Bucket, type ModeFilter,
} from "./playerStats";
import { Goals } from "./Goals";
import { Habits } from "./Habits";
import { HeroPicks } from "./HeroPicks";
import { Choice, Message, Panel, Portrait, Tabs, Tile, count, decimal, pct, shortDate } from "./parts";
import { useBenchmark, useHeroRoster, useNews, usePlayer, useSocial } from "./queries";

const MatchTimeline = lazy(() => import("./MatchTimeline"));

const PERIODS = [["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"], ["temporada", "Temporada atual"], ["patch", "Desde o último patch"], ["tudo", "Tudo"]] as const;
const MODES = [["todas", "Normal + ranqueada"], ["ranked", "Só ranqueada"], ["brawl", "Street Brawl"]] as const;
type Period = (typeof PERIODS)[number][0];

interface HeroInfo { name: string; iconUrl: string | null }
type HeroLookup = (id: number) => HeroInfo;

export interface MyGameProps {
  steamId: string;
  profile: { personaName: string; avatarUrl: string | null };
  setNotice: (text: string) => void;
}

export function MyGame({ steamId, profile, setNotice }: MyGameProps) {
  const { params } = useRoute();
  const view = ["herois", "habitos", "metas", "partidas", "historico", "companhia"].find((v) => v === params.get("ver")) ?? "evolucao";
  const playerQuery = usePlayer(steamId);
  const roster = useHeroRoster().data;
  const heroes = useMemo(() => new Map((roster?.heroes ?? []).map((h) => [h.heroId, h])), [roster]);
  const hero: HeroLookup = (id) => heroes.get(id) ?? { name: `Herói ${id}`, iconUrl: null };
  const [openMatch, setOpenMatch] = useState<number | null>(null);
  const player = playerQuery.data;

  return (
    <div className="space-y-4">
      <Tabs
        label="Meu jogo"
        items={[
          { to: "/deadlock", text: "Evolução", active: view === "evolucao" },
          { to: "/deadlock?ver=herois", text: "Com quem jogar", active: view === "herois" },
          { to: "/deadlock?ver=habitos", text: "Hábitos", active: view === "habitos" },
          { to: "/deadlock?ver=metas", text: "Metas", active: view === "metas" },
          { to: "/deadlock?ver=partidas", text: "Partidas", active: view === "partidas" },
          { to: "/deadlock?ver=historico", text: "Histórico", active: view === "historico" },
          { to: "/deadlock?ver=companhia", text: "Companhia", active: view === "companhia" },
        ]}
      />
      {view === "companhia" ? (
        <Company steamId={steamId} />
      ) : view === "historico" ? (
        <AllTime steamId={steamId} profile={profile} setNotice={setNotice} />
      ) : playerQuery.isPending ? (
        <Message>Buscando suas partidas…</Message>
      ) : !player?.available ? (
        <Panel title="Sem partidas para mostrar">
          <Message>{player?.error ?? "Não consegui buscar suas partidas agora."}</Message>
          <button type="button" onClick={() => void playerQuery.refetch()} className="paper px-4 text-sm font-extrabold">
            Tentar de novo
          </button>
        </Panel>
      ) : view === "herois" ? (
        <HeroPicks player={player} />
      ) : view === "habitos" ? (
        <HabitsView player={player} />
      ) : view === "metas" ? (
        <Goals steamId={steamId} player={player} heroes={roster?.heroes ?? []} />
      ) : view === "partidas" ? (
        <Matches player={player} hero={hero} onOpen={setOpenMatch} />
      ) : (
        <Evolution player={player} hero={hero} name={profile.personaName} setNotice={setNotice} onOpen={setOpenMatch} />
      )}
      {openMatch !== null && (
        <Suspense fallback={null}>
          <MatchTimeline steamId={steamId} matchId={openMatch} onClose={() => setOpenMatch(null)} />
        </Suspense>
      )}
    </div>
  );
}

function usePeriod(player: PlayerResponse) {
  const { params } = useRoute();
  const news = useNews().data?.items;
  const period = PERIODS.find(([id]) => id === params.get("de"))?.[0] ?? "90";
  const mode: ModeFilter = MODES.find(([id]) => id === params.get("modo"))?.[0] ?? "todas";
  const [now] = useState(() => Date.now() / 1000);
  const patch = news?.find((n) => n.kind === "balance");
  const patchAt = patch ? Date.parse(patch.date) / 1000 : null;
  const since: Record<Period, number> = {
    "30": now - 30 * 86400,
    "90": now - 90 * 86400,
    temporada: player.season.start,
    patch: patchAt ?? player.season.start,
    tudo: 0,
  };
  const matches = useMemo(
    () => filterMatches(player.matches, since[period], mode),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player.matches, period, mode, patchAt],
  );
  return { period, mode, matches, now, patchAt, patchTitle: patch?.title ?? null };
}

function PeriodBar({ period, mode }: { period: Period; mode: ModeFilter }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      <Choice label="Período" value={period} options={PERIODS} onChange={(v) => setParams({ de: v === "90" ? null : v })} />
      <Choice label="Modo" value={mode} options={MODES} onChange={(v) => setParams({ modo: v === "todas" ? null : v })} />
    </div>
  );
}

function HabitsView({ player }: { player: PlayerResponse }) {
  const { period, mode, matches } = usePeriod(player);
  return (
    <>
      <PeriodBar period={period} mode={mode} />
      <Habits all={player.matches} matches={matches} />
    </>
  );
}

function Evolution({ player, hero, name, setNotice, onOpen }: { player: PlayerResponse; hero: HeroLookup; name: string; setNotice: (t: string) => void; onOpen: (id: number) => void }) {
  const { period, mode, matches, now, patchAt, patchTitle } = usePeriod(player);
  const total = summarize(matches);
  const [low, high] = winRateRange(total.wins, total.matches);
  const { buckets, weeks } = useMemo(() => byWeek(matches, now), [matches, now]);
  const series = (value: (b: Bucket) => number): ChartPoint[] =>
    buckets.map((b) => ({
      label: shortDate(b.start),
      value: b.matches >= 3 ? value(b) : null,
      note: `${count(b.matches)} ${b.matches === 1 ? "partida" : "partidas"}`,
    }));
  const every = weeks === 1 ? "Por semana" : `A cada ${weeks} semanas`;

  return (
    <>
      <RankBanner player={player} />
      <PeriodBar period={period} mode={mode} />
      {matches.length === 0 ? (
        <Panel title="Nenhuma partida nesse recorte"><Message>Escolhe um período maior ou outro modo.</Message></Panel>
      ) : (
        <>
          <Ribbon matches={matches} hero={hero} onOpen={onOpen} />
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-[var(--border)] py-5 sm:grid-cols-4">
            <Tile value={pct(total.winRate)} label="vitórias" note={`${total.wins} de ${total.matches} · provável ${Math.round(low * 100)}–${Math.round(high * 100)}%`} />
            <Tile value={formatKda(total.kda)} label="KDA" note={`${decimal(total.deaths)} mortes por partida`} />
            <Tile value={count(total.soulsPerMin)} label="almas por minuto" />
            <Tile value={`${count(total.hours)}h`} label="em partida" note={`maior sequência: ${bestStreak(matches)} vitórias`} />
          </div>
          <div className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-2">
            <RankPanel player={player} />
            <Panel title="Vitórias ao longo do tempo" note={`${every}. Trechos com menos de 3 partidas ficam em branco.`}>
              <LineChart title="Taxa de vitória" points={series((b) => b.winRate)} format={pct} reference={{ value: 0.5, label: "50%" }} />
            </Panel>
            <Panel title="Almas por minuto" note={every}>
              <LineChart title="Almas por minuto" points={series((b) => b.soulsPerMin)} format={count} />
            </Panel>
            <Panel title="Mortes por partida" note={`${every}. Aqui, descer é melhorar.`}>
              <LineChart title="Mortes por partida" points={series((b) => b.deaths)} format={decimal} />
            </Panel>
          </div>
          {mode !== "brawl" && <Level matches={matches} badge={player.badge} tiers={player.tiers} hero={hero} />}
          <div className="grid items-start gap-x-10 gap-y-4 xl:grid-cols-2">
            {patchAt !== null && <PatchCompare player={player} mode={mode} patchAt={patchAt} title={patchTitle ?? ""} />}
            <SeasonButton player={player} hero={hero} name={name} setNotice={setNotice} />
          </div>
        </>
      )}
    </>
  );
}

function rankName(player: Pick<PlayerResponse, "tiers">, badge: number): string {
  return `${player.tiers.find((t) => t.tier === Math.floor(badge / 10))?.name ?? `Rank ${Math.floor(badge / 10)}`} ${badge % 10}`;
}

function RankBanner({ player }: { player: PlayerResponse }) {
  if (player.badge === null) return null;
  const image = player.tiers.find((t) => t.tier === Math.floor(player.badge! / 10))?.images[(player.badge % 10) - 1];
  const below = rankPercentile(player.distribution, player.badge);
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      {image && <img src={image} alt="" className="h-24 w-24 shrink-0 object-contain sm:h-36 sm:w-36" />}
      <div className="min-w-0">
        <p className="font-[family-name:var(--display)] text-4xl font-bold leading-none text-[var(--text)] sm:text-7xl">{rankName(player, player.badge)}</p>
        {below !== null && (
          <p className="mt-2 text-base text-[var(--dim)]">Acima de {pct(Math.min(below, 0.999))} dos jogadores ranqueados da temporada</p>
        )}
      </div>
    </div>
  );
}

/** Partidas em ordem, a mais recente à direita: vitória sobe, derrota desce. */
function Ribbon({ matches, hero, onOpen }: { matches: PlayerMatch[]; hero: HeroLookup; onOpen: (id: number) => void }) {
  const list = matches.slice(0, 24).reverse();
  return (
    <section aria-label="Últimas partidas em sequência">
      <p className="text-sm text-[var(--dim)]">Vitórias acima da linha, derrotas abaixo. Toca para abrir a partida.</p>
      {/* row-reverse: a rolagem já começa na partida mais recente. */}
      <div className="mt-2 flex flex-row-reverse overflow-x-auto">
        <ol className="flex w-full min-w-max">
          {list.map((m) => (
            <li key={m.id} className="relative h-24 w-10 shrink-0 grow border-[var(--border)]">
              <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-[var(--border)]" />
              <button
                type="button"
                onClick={() => onOpen(m.id)}
                title={`${hero(m.heroId).name}, ${m.k}/${m.d}/${m.a}, ${shortDate(m.t)}`}
                aria-label={`${m.won ? "Vitória" : "Derrota"} com ${hero(m.heroId).name}, ${m.k}/${m.d}/${m.a}, ${shortDate(m.t)}`}
                className={`absolute left-1/2 flex h-12 w-9 -translate-x-1/2 justify-center ${
                  m.won ? "top-0 items-start border-b-4 border-[var(--green)]" : "bottom-0 items-end border-t-4 border-[var(--red)]"
                }`}
              >
                <Portrait url={hero(m.heroId).iconUrl} name={hero(m.heroId).name} />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function RankPanel({ player }: { player: PlayerResponse }) {
  const ranked = useMemo(() => player.matches.filter((m) => m.badge !== null).slice(0, 200).reverse(), [player.matches]);
  if (player.badge === null || ranked.length === 0) {
    return <Panel title="Rank"><Message>Joga uma partida ranqueada para ver seu rank e a evolução dele aqui.</Message></Panel>;
  }
  const positions = ranked.map((m) => rankPosition(m.badge!));
  const floor = Math.floor(Math.min(...positions) / 6) * 6;
  const top = Math.max(...positions);
  const ticks = Array.from({ length: Math.floor((top - floor) / 6) + 2 }, (_, i) => floor + i * 6);
  const nameAt = (position: number): string => rankName(player, (Math.floor(position / 6) + 1) * 10 + (position % 6) + 1);
  return (
    <Panel title="Evolução do rank" note={`Rank com que você entrou em cada uma das últimas ${ranked.length} ranqueadas, inclusive de temporadas passadas.`}>
      <LineChart
        title="Evolução do rank"
        points={ranked.map((m) => ({
          label: shortDate(m.t),
          value: rankPosition(m.badge!),
          note: m.delta !== null ? `${m.won ? "vitória" : "derrota"}, ${m.delta > 0 ? "+" : ""}${m.delta} pontos` : m.won ? "vitória" : "derrota",
        }))}
        format={nameAt}
        ticks={ticks}
        tickLabel={(v) => (player.tiers.find((t) => t.tier === v / 6 + 1)?.name ?? "")}
      />
    </Panel>
  );
}

function Level({ matches, badge, tiers, hero }: { matches: PlayerMatch[]; badge: number | null; tiers: PlayerResponse["tiers"]; hero: HeroLookup }) {
  const lines = useMemo(() => byHero(matches).filter((h) => h.matches >= 5), [matches]);
  const [picked, setPicked] = useState<number | null>(null);
  const [sameRank, setSameRank] = useState(true);
  const heroId = lines.some((h) => h.heroId === picked) ? picked : lines[0]?.heroId ?? null;
  const tier = sameRank && badge ? Math.floor(badge / 10) : 0;
  const query = useBenchmark(heroId, tier);
  if (heroId === null) {
    return <Panel title="Você contra o seu nível"><Message>Precisa de pelo menos 5 partidas com o mesmo herói no período.</Message></Panel>;
  }
  const mine = matches.filter((m) => m.heroId === heroId);
  const rows = query.data?.available ? compareToRuler(mine, query.data.metrics) : [];
  const weakest = [...rows].sort((a, b) => a.score - b.score)[0];
  const strongest = [...rows].sort((a, b) => b.score - a.score)[0];
  const tierName = tiers.find((t) => t.tier === tier)?.name;
  return (
    <Panel
      title="Você contra o seu nível"
      note={`Sua partida típica com ${hero(heroId).name} (${mine.length} partidas) contra as partidas ${tierName ? `do rank ${tierName}` : "de todos os ranks"} nos últimos 30 dias. 50 é o meio; maior é sempre melhor.`}
      right={
        <div className="flex flex-wrap gap-2">
          <Choice label="Herói" value={String(heroId)} options={lines.slice(0, 15).map((h) => [String(h.heroId), hero(h.heroId).name] as const)} onChange={(v) => setPicked(Number(v))} />
          {badge !== null && (
            <Choice label="Comparar com" value={sameRank ? "meu" : "todos"} options={[["meu", "meu rank"], ["todos", "todos"]] as const} onChange={(v) => setSameRank(v === "meu")} />
          )}
        </div>
      }
    >
      {query.isPending ? <Message>Buscando a comparação…</Message> : !query.data?.available ? <Message>{query.data?.error ?? "Não consegui comparar agora."}</Message> : (
        <>
          <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 3xl:grid-cols-3">
            {rows.map((r) => (
              <li key={r.metric}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-bold text-[var(--text)]">{r.label}</span>
                  <span className="text-[var(--dim)]">
                    <strong className="text-[var(--text)]">{decimal(r.value)}</strong> · meio {decimal(r.typical)}
                  </span>
                </div>
                <div className="relative mt-1.5 h-2 bg-[var(--border)]" role="img" aria-label={`Posição ${Math.round(r.score)} de 100`}>
                  <div className="h-full bg-[var(--you)]" style={{ width: `${r.score}%` }} />
                  <span aria-hidden="true" className="absolute -top-1 left-1/2 h-4 w-1 bg-[var(--sapphire)]" />
                </div>
                <p className="mt-0.5 text-xs text-[var(--dim)]">melhor que cerca de {Math.round(r.score)}% das partidas</p>
              </li>
            ))}
          </ul>
          {strongest && weakest && (
            <p className="mt-4 rounded-xl bg-[var(--surface-2)] px-4 py-3 text-sm leading-relaxed text-[var(--text)]">
              {strongest.score >= 60 && <>Seu ponto forte é <strong>{strongest.label.toLowerCase()}</strong>. </>}
              {weakest.score < 40 ? weakest.advice : "Nenhum ponto claramente abaixo do comum: você está no nível dessas partidas."}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function PatchCompare({ player, mode, patchAt, title }: { player: PlayerResponse; mode: ModeFilter; patchAt: number; title: string }) {
  const [now] = useState(() => Date.now() / 1000);
  const span = now - patchAt;
  const all = filterMatches(player.matches, 0, mode);
  const after = summarize(all.filter((m) => m.t >= patchAt));
  const before = summarize(all.filter((m) => m.t < patchAt && m.t >= patchAt - span));
  if (after.matches < 5 || before.matches < 5) return null;
  const small = Math.min(after.matches, before.matches) < 30;
  const rows: [string, string, string][] = [
    ["Vitórias", pct(before.winRate), pct(after.winRate)],
    ["KDA", formatKda(before.kda), formatKda(after.kda)],
    ["Almas por minuto", count(before.soulsPerMin), count(after.soulsPerMin)],
    ["Mortes por partida", decimal(before.deaths), decimal(after.deaths)],
  ];
  return (
    <Panel title="Antes e depois do último patch" note={`${newsTitle(title)}, ${shortDate(patchAt)}. Mesma duração dos dois lados (${Math.round(span / 86400)} dias).${small ? " Poucas partidas: diferenças pequenas podem ser acaso." : ""}`}>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-[var(--dim)]">
          <tr><th className="pb-2 font-semibold">Número</th><th className="pb-2 text-right font-semibold">Antes ({before.matches})</th><th className="pb-2 text-right font-semibold">Depois ({after.matches})</th></tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label} className="border-t border-[var(--border)]">
              <th scope="row" className="py-2 text-left font-semibold text-[var(--text)]">{label}</th>
              <td className="py-2 text-right text-[var(--dim)]">{a}</td>
              <td className="py-2 text-right font-bold text-[var(--text)]">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function Matches({ player, hero, onOpen }: { player: PlayerResponse; hero: HeroLookup; onOpen: (id: number) => void }) {
  const [shown, setShown] = useState(20);
  return (
      <Panel title="Últimas partidas" note="Toca numa partida para ver a linha do tempo dela.">
        <ul className="grid grid-cols-1 gap-1.5 xl:grid-cols-2 3xl:grid-cols-3">
          {player.matches.slice(0, shown).map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onOpen(m.id)} className="flex w-full items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 py-2 text-left hover:bg-[var(--border)]">
                <span className={`w-16 shrink-0 text-xs font-extrabold ${m.won ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{m.won ? "Vitória" : "Derrota"}</span>
                <Portrait url={hero(m.heroId).iconUrl} name={hero(m.heroId).name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-[var(--text)]">{hero(m.heroId).name}</span>
                  <span className="block text-xs text-[var(--dim)]">
                    {shortDate(m.t)} · {Math.round(m.durationS / 60)} min · {m.mode === "ranked" ? "ranqueada" : m.mode === "brawl" ? "Street Brawl" : "normal"}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm font-bold text-[var(--text)]">
                  {m.k}/{m.d}/{m.a}
                  {m.delta !== null && <span className="block text-xs font-semibold text-[var(--dim)]">{m.delta > 0 ? "+" : ""}{m.delta} pts</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {shown < player.matches.length && (
          <button type="button" onClick={() => setShown((n) => n + 20)} className="mt-3 w-full rounded-xl bg-[var(--surface-2)] text-sm font-extrabold text-[var(--text)] hover:bg-[var(--border)]">
            Mostrar mais
          </button>
        )}
      </Panel>
  );
}

function AllTime({ steamId, profile, setNotice }: MyGameProps) {
  const stats = useDeadlockStats(true, steamId);
  return (
    <Panel title="Desde o começo: heróis, itens, patronos e cards" note="Soma todas as partidas registradas no modo normal. A primeira carga pode levar alguns segundos.">
      <DeadlockSection stats={stats.data} pending={stats.isPending} showMatchExplorer profile={profile} setNotice={setNotice} />
    </Panel>
  );
}

function Company({ steamId }: { steamId: string }) {
  const query = useSocial(steamId);
  const data = query.data;
  if (query.isPending) return <Message>Buscando com quem você joga…</Message>;
  if (!data?.available) return <Message>{data?.error ?? "Não consegui buscar com quem você joga agora."}</Message>;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {([["Quem mais joga com você", data.mates, "Pelo menos 10 partidas no mesmo time."], ["Quem mais joga contra você", data.enemies, "Pelo menos 5 partidas em times opostos."]] as const).map(([title, rows, note]) => (
        <Panel key={title} title={title} note={`${note} A porcentagem é a sua de vitórias; com poucas partidas, varia bastante.`}>
          {rows.length === 0 ? <Message>Ninguém se repete o bastante ainda.</Message> : (
            <ul className="space-y-1.5">
              {rows.map((r) => (
                <li key={r.accountId} className="flex items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 py-2">
                  <Portrait url={r.avatarUrl} name={r.name} />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--text)]">{r.name}</span>
                  <span className="shrink-0 text-right text-sm font-bold text-[var(--text)]">
                    {pct(r.wins / r.matches)}
                    <span className="block text-xs font-semibold text-[var(--dim)]">{r.wins} de {r.matches}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ))}
    </div>
  );
}

function SeasonButton({ player, hero, name, setNotice }: { player: PlayerResponse; hero: HeroLookup; name: string; setNotice: (t: string) => void }) {
  const [busy, setBusy] = useState(false);
  const matches = useMemo(() => filterMatches(player.matches, player.season.start, "todas"), [player]);
  if (matches.length < 10) return null;
  async function download() {
    setBusy(true);
    try {
      const { renderSeasonCard } = await import("./seasonCard");
      const total = summarize(matches);
      const top = byHero(matches).slice(0, 3);
      const peak = matches.reduce<number | null>((best, m) => (m.badge !== null && (best === null || rankPosition(m.badge) > rankPosition(best)) ? m.badge : best), null);
      const blob = await renderSeasonCard({
        name,
        season: player.season.name,
        range: `${shortDate(player.season.start)} a ${shortDate(Math.min(player.season.end, Date.now() / 1000))}`,
        stats: [
          [count(total.matches), "partidas"], [pct(total.winRate), "vitórias"],
          [formatKda(total.kda), "KDA"], [`${count(total.hours)}h`, "em partida"],
          [String(bestStreak(matches)), "vitórias seguidas"], [peak ? rankName(player, peak) : "—", "maior rank"],
        ],
        heroes: top.map((h) => ({ name: hero(h.heroId).name, iconUrl: hero(h.heroId).iconUrl, line: `${h.matches} partidas · ${pct(h.winRate)} de vitórias` })),
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "deadlock-temporada.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    } catch {
      setNotice("Não consegui gerar a retrospectiva agora.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title="Retrospectiva da temporada" note={`Um card com as suas ${matches.length} partidas registradas na ${player.season.name}, para guardar ou compartilhar.`}>
      <button type="button" onClick={() => void download()} disabled={busy} className="paper px-5 text-sm font-extrabold disabled:opacity-60">
        {busy ? "Gerando…" : "Baixar imagem"}
      </button>
    </Panel>
  );
}

