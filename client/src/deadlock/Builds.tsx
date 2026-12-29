// Builds de um herói: tabela, build aberta ao lado e as análises embaixo.

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BuildItemGap, BuildListResponse, BuildRow, BuildStatsResponse, BuildStyle } from "../../../shared/deadlock";
import type { BuildDetailItem } from "../api";
import { copyText, formatBuyTime } from "../DeadlockViews";
import { formatKda } from "../format";
import { setParams, slugify, useRoute } from "../router";
import { LineChart, Sparkline, niceTicks, useWidth } from "./charts";
import { gapTicks, soulGaps, keyItems, logTicks, margin, pickBuilds, pp, verdict, winRate, type SortKey, type Verdict } from "./buildMath";
import { byHero } from "./playerStats";
import { Choice, Message, MetaFilterBar, Panel, Portrait, count, decimal } from "./parts";
import { useBuildDetail, useBuildList, useBuildStats, useHeroRoster, usePlayer } from "./queries";

const MODES = [["todas", "Normal + ranqueada"], ["ranked", "Só ranqueada"], ["unranked", "Só normal"]] as const;
const MINIMUMS = [["0", "20 ou mais"], ["100", "100 ou mais"], ["1000", "1.000 ou mais"], ["10000", "10.000 ou mais"]] as const;
const UPDATED = [["0", "Qualquer data"], ["7", "Últimos 7 dias"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"]] as const;
const DURATIONS = [["todas", "Qualquer duração"], ["curta", "Menos de 20 min"], ["media", "20 a 40 min"], ["longa", "40 min ou mais"]] as const;
const GENERATED = [["todas", "Mostrar"], ["sem", "Esconder"], ["so", "Só elas"]] as const;
const NOTES = [["todas", "Tanto faz"], ["0", "Com alguma nota"], ["0.25", "Em 25% dos itens"], ["0.5", "Em 50% dos itens"], ["0.75", "Em 75% dos itens"]] as const;
const PLAYERS = [["0", "Qualquer número"], ["5", "5 ou mais"], ["25", "25 ou mais"], ["50", "50 ou mais"], ["250", "250 ou mais"]] as const;
const COLUMNS = [["geral", "Visão geral"], ["luta", "Luta"], ["farm", "Farm"]] as const;
type Columns = (typeof COLUMNS)[number][0];
const TAGS: [number, string][] = [
  [1052421347, "Para iniciantes"], [1150155374, "Para intermediários"], [3797987367, "Para avançados"], [47026193, "Arma"],
  [36498494, "Espírito"], [4213205702, "Vitalidade"], [2592289373, "Dano"], [2579669585, "Tiro na cabeça"], [3401565923, "Corpo a corpo"],
  [4216803923, "Controle de grupo"], [255841590, "Enfraquecer"], [38758251, "Cura"], [3238474489, "Mobilidade"], [953263904, "Utilidade"],
];
/** Códigos de idioma da Steam. */
const LANGUAGES: Record<number, string> = {
  0: "Inglês", 1: "Alemão", 2: "Francês", 3: "Italiano", 4: "Coreano", 5: "Espanhol", 6: "Chinês", 7: "Chinês tradicional", 8: "Russo",
  9: "Tailandês", 10: "Japonês", 11: "Português (Portugal)", 12: "Polonês", 13: "Dinamarquês", 14: "Holandês", 15: "Finlandês",
  16: "Norueguês", 17: "Sueco", 18: "Húngaro", 19: "Tcheco", 20: "Romeno", 21: "Turco", 22: "Português (Brasil)", 23: "Búlgaro",
  24: "Grego", 25: "Árabe", 26: "Ucraniano", 27: "Espanhol (América Latina)", 28: "Vietnamita",
};

const rate = (v: number): string => `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const whole = (v: number): string => `${Math.round(v * 100)}%`;
const fullDate = (unix: number): string => new Date(unix * 1000).toLocaleDateString("pt-BR");
const MARK: Record<Verdict, { sign: string; color: string; text: string }> = {
  acima: { sign: "▲", color: "text-[var(--green)]", text: "acima da média" },
  perto: { sign: "", color: "text-[var(--dim)]", text: "dentro da margem" },
  abaixo: { sign: "▼", color: "text-[var(--red)]", text: "abaixo da média" },
};

export function Builds({ steamId }: { steamId: string }) {
  const { params } = useRoute();
  const roster = useHeroRoster().data;
  const player = usePlayer(steamId);
  const heroes = useMemo(() => [...(roster?.heroes ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [roster]);
  // Sem herói na URL, abre no mais jogado da pessoa.
  const favorite = useMemo(() => (player.data?.available ? byHero(player.data.matches)[0]?.heroId : undefined), [player.data]);
  const asked = params.get("heroi");
  const hero = heroes.find((h) => slugify(h.name) === asked)
    ?? (player.isPending ? undefined : heroes.find((h) => h.heroId === favorite) ?? heroes[0]);
  const mode = MODES.find(([id]) => id === params.get("modo"))?.[0] ?? "todas";
  const duration = DURATIONS.find(([id]) => id === params.get("duracao"))?.[0] ?? "todas";
  const list = useBuildList(hero?.heroId ?? null, mode, duration);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="heading text-[var(--text)]">Builds</h2>
        <p className="mt-1 max-w-[70ch] text-pretty text-sm text-[var(--dim)]">
          Como vão as builds da comunidade. Conta a build que a pessoa tinha escolhido no começo da partida, mesmo que ela tenha trocado depois.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {hero && (
          <div className="flex items-center gap-2">
            <Portrait url={hero.iconUrl} name={hero.name} />
            <Choice label="Herói" value={slugify(hero.name)} options={heroes.map((h) => [slugify(h.name), h.name] as const)} onChange={(v) => setParams({ heroi: v, build: null })} />
          </div>
        )}
        <Choice label="Modo" value={mode} options={MODES} onChange={(v) => setParams({ modo: v === "todas" ? null : v })} />
        <MetaFilterBar />
        <Choice label="Duração" value={duration} options={DURATIONS} onChange={(v) => setParams({ duracao: v === "todas" ? null : v })} />
      </div>
      {!hero || list.isPending ? <Message>Buscando as builds…</Message> : !list.data?.available ? (
        <Message>{list.data?.error ?? "Não consegui buscar as builds agora."}</Message>
      ) : <HeroBuilds key={hero.heroId} heroId={hero.heroId} data={list.data} mode={mode} duration={duration} asked={Number(params.get("build")) || null} />}
    </div>
  );
}

function HeroBuilds({ heroId, data, mode, duration, asked }: { heroId: number; data: BuildListResponse; mode: string; duration: string; asked: number | null }) {
  const [text, setText] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tag, setTag] = useState("0");
  const [language, setLanguage] = useState("todos");
  const [minimum, setMinimum] = useState<(typeof MINIMUMS)[number][0]>("0");
  const [updated, setUpdated] = useState<(typeof UPDATED)[number][0]>("0");
  const [generated, setGenerated] = useState<(typeof GENERATED)[number][0]>("todas");
  const [notes, setNotes] = useState<(typeof NOTES)[number][0]>("todas");
  const [players, setPlayers] = useState<(typeof PLAYERS)[number][0]>("0");
  const [columns, setColumns] = useState<Columns>("geral");
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "partidas", up: false });
  const [now] = useState(() => Date.now() / 1000);
  const panel = useRef<HTMLDivElement>(null);
  const average = data.totalWins / data.totalMatches;

  const rows = useMemo(
    () => pickBuilds(data.builds, {
      text, tag: Number(tag) || null, language: language === "todos" ? null : Number(language), minMatches: Number(minimum),
      updatedSince: updated === "0" ? 0 : now - Number(updated) * 86400,
      minPlayers: Number(players), generated, minNoted: notes === "todas" ? null : Number(notes),
    }, sort.key, sort.up),
    [data.builds, text, tag, language, minimum, updated, players, generated, notes, sort, now],
  );
  const languages = useMemo(
    () => [...new Set(data.builds.map((b) => b.language).filter((l): l is number => l !== null))]
      .map((l) => [String(l), LANGUAGES[l] ?? `Idioma ${l}`] as const).sort((a, b) => a[1].localeCompare(b[1])),
    [data.builds],
  );
  const tags = TAGS.filter(([id]) => data.builds.some((b) => b.tags.includes(id))).map(([id, name]) => [String(id), name] as const);
  const openId = asked ?? rows[0]?.buildId ?? data.builds[0]?.buildId ?? 0;
  const open = data.builds.find((b) => b.buildId === openId);
  const stats = useBuildStats(heroId, openId, mode, duration);

  function changeColumns(next: Columns) {
    setColumns(next);
    // Não deixa a tabela ordenada por uma coluna que sumiu.
    if (sort.key !== "partidas" && sort.key !== "vitorias") setSort({ key: "partidas", up: false });
  }

  function select(id: number) {
    setParams({ build: String(id) });
    // No celular a build abre embaixo da tabela: leva a pessoa até ela.
    if (!matchMedia("(min-width: 1280px)").matches) panel.current?.scrollIntoView({ block: "start" });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
          Buscar
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nome, autor ou ID" className="field w-44 rounded-xl px-3 py-1.5 text-sm font-semibold text-[var(--text)]" />
        </label>
        <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)} className="link min-h-9 text-sm sm:hidden">{filtersOpen ? "Menos filtros" : "Mais filtros"}</button>
        <div className={`${filtersOpen ? "flex" : "hidden"} flex-wrap items-center gap-x-4 gap-y-2 sm:contents`}>
        <Choice label="Etiqueta" value={tag} options={[["0", "Todas"], ...tags]} onChange={setTag} />
        <Choice label="Idioma" value={language} options={[["todos", "Todos"], ...languages]} onChange={setLanguage} />
        <Choice label="Atualizada" value={updated} options={UPDATED} onChange={setUpdated} />
        <Choice label="Partidas" value={minimum} options={MINIMUMS} onChange={setMinimum} />
        <Choice label="Jogadores" value={players} options={PLAYERS} onChange={setPlayers} />
        <Choice label="Notas do autor" value={notes} options={NOTES} onChange={setNotes} />
        <Choice label="Feitas por IA" value={generated} options={GENERATED} onChange={setGenerated} />
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem] 3xl:grid-cols-[minmax(0,1fr)_32rem]">
        <section aria-label="Lista de builds" className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm text-[var(--dim)]">
            <strong className="text-[var(--text)]">{count(data.totalBuilds)}</strong> builds · média de vitórias <strong className="text-[var(--text)]">{rate(average)}</strong>
            {data.totalBuilds > data.builds.length && ` · na lista, as ${data.builds.length} mais jogadas`}
          </p>
          <Choice label="Colunas" value={columns} options={COLUMNS} onChange={changeColumns} />
          </div>
          {rows.length === 0 ? <Message>Nenhuma build com esses filtros.</Message> : (
            <BuildTable rows={rows} average={average} openId={openId} columns={columns} sort={sort} onSort={(key) => setSort((s) => ({ key, up: s.key === key && !s.up }))} onOpen={select} />
          )}
        </section>
        <div ref={panel} className="min-w-0 scroll-mt-4">
          <BuildPanel heroId={heroId} buildId={openId} row={open} stats={stats.data} />
        </div>
      </div>
      <section aria-label="A build nas partidas" className="space-y-2 border-t border-[var(--border)] pt-4">
        {stats.isPending ? <Message>Buscando os números dessa build…</Message> : !stats.data?.available ? (
          <Message>{stats.data?.error ?? "Não consegui buscar os números dessa build agora."}</Message>
        ) : <BuildAnalysis name={open?.name ?? `Build #${openId}`} row={open} stats={stats.data} average={average} style={data.average} />}
      </section>
      {data.builds.length >= 5 && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-4 xl:grid-cols-[minmax(0,1fr)_24rem] 3xl:grid-cols-[minmax(0,1fr)_32rem]">
        <Panel title="Todas as builds comparadas" note="Cada marca é uma build: mais à direita, mais jogada; mais alta, vence mais. Toca numa para abrir.">
          <Scatter builds={data.builds} average={average} openId={openId} onOpen={(id) => setParams({ build: String(id) })} />
        </Panel>
        <ItemGaps items={data.items} />
        </div>
      )}
    </>
  );
}

/** Colunas trocadas pela opção "Colunas". */
const TABLE_STYLES: Record<Exclude<Columns, "geral">, [keyof BuildStyle, string, (v: number) => string][]> = {
  luta: [["kda", "KDA", formatKda], ["kills", "Abates", decimal], ["damagePerMin", "Dano/min", count], ["accuracy", "Precisão", rate], ["headshots", "Na cabeça", rate]],
  farm: [["soulsPerMin", "Almas/min", count], ["lastHits", "Last hits", count], ["objectiveDamage", "Objetivos", count], ["level", "Nível", decimal], ["durationS", "Duração", (v) => formatBuyTime(v) ?? "—"]],
};

function BuildTable({ rows, average, openId, columns, sort, onSort, onOpen }: {
  rows: BuildRow[]; average: number; openId: number; columns: Columns; sort: { key: SortKey; up: boolean }; onSort: (key: SortKey) => void; onOpen: (id: number) => void;
}) {
  const head = (key: SortKey, label: string, hide = "") => (
    <th aria-sort={sort.key === key ? (sort.up ? "ascending" : "descending") : undefined} className={`${hide} bg-[var(--surface)] px-2 text-right font-semibold`}>
      <button type="button" onClick={() => onSort(key)} className={`min-h-10 whitespace-nowrap ${sort.key === key ? "text-[var(--accent)]" : "hover:text-[var(--text)]"}`}>
        {label} <span aria-hidden="true">{sort.key === key ? (sort.up ? "↑" : "↓") : "↕"}</span>
      </button>
    </th>
  );
  const general = columns === "geral";
  const extra = columns === "geral" ? [] : TABLE_STYLES[columns];
  return (
    <div tabIndex={0} role="group" aria-label="Tabela de builds, com rolagem" className="relative max-h-[26rem] overflow-auto border border-[var(--border)] xl:max-h-[46rem]">
      <table className={`w-full text-sm ${general ? "" : "min-w-[40rem]"}`}>
        <thead className="sticky top-0 z-10 text-xs text-[var(--dim)]">
          <tr>
            <th className="hidden bg-[var(--surface)] px-2 text-right font-semibold sm:table-cell">#</th>
            <th className={`bg-[var(--surface)] px-2 text-left font-semibold ${general ? "" : "sticky left-0 z-10"}`}>Build</th>
            {head("partidas", "Partidas")}
            {general && head("jogadores", "Jogadores", "hidden md:table-cell xl:hidden 3xl:table-cell")}
            {head("vitorias", "Vitórias")}
            {general && <th className="hidden bg-[var(--surface)] px-2 text-right font-semibold sm:table-cell">Contra a média</th>}
            {general && head("escolha", "Escolha em 7 dias", "hidden 3xl:table-cell")}
            {general && head("atualizada", "Atualizada", "hidden lg:table-cell xl:hidden 3xl:table-cell")}
            {extra.map(([key, label]) => <Fragment key={key}>{head(key, label)}</Fragment>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((b, i) => {
            const win = winRate(b);
            const mark = MARK[verdict(win, b.matches, average)];
            const m = margin(win, b.matches);
            return (
              <tr
                key={b.buildId}
                onClick={() => onOpen(b.buildId)}
                className={`group cursor-pointer border-t border-[var(--border)] text-right text-[var(--text)] ${b.buildId === openId ? "bg-[var(--surface-2)] shadow-[inset_3px_0_0_var(--accent)]" : "hover:bg-[var(--lit)]"}`}
              >
                <td className="hidden px-2 text-[var(--dim)] sm:table-cell">{i + 1}</td>
                <th scope="row" className={`w-full max-w-0 px-2 py-1.5 text-left font-bold ${general ? "" : `sticky left-0 ${b.buildId === openId ? "bg-[var(--surface-2)]" : "bg-[var(--bg)] group-hover:bg-[var(--lit)]"}`}`}>
                  <span className="flex items-center gap-2">
                    <button type="button" aria-pressed={b.buildId === openId} title={b.name} className="block min-w-0 truncate text-left">{b.name}</button>
                    {b.generated && <span title="Montada por um site ou ferramenta a partir de estatísticas" className="shrink-0 rounded-lg border border-[var(--sapphire)] px-1 text-[11px] leading-4 text-[var(--sapphire)]">IA</span>}
                  </span>
                  <span className="block truncate text-xs font-normal text-[var(--dim)]">
                    {b.author ?? "Autor desconhecido"}{b.language !== null && b.language !== 0 && ` · ${LANGUAGES[b.language] ?? "Outro idioma"}`}
                  </span>
                </th>
                <td className="px-2">{count(b.matches)}</td>
                {general && <td className="hidden px-2 text-[var(--dim)] md:table-cell xl:hidden 3xl:table-cell">{count(b.players)}</td>}
                <td className="whitespace-nowrap px-2 font-bold"><span className="mr-2 hidden sm:inline"><Sparkline values={b.weeks} /></span>{rate(win)}</td>
                {general && <>
                <td className={`hidden whitespace-nowrap px-2 sm:table-cell ${mark.color}`} title={`${mark.text}: entre ${pp(win - m - average)} e ${pp(win + m - average)}`}>
                  <span aria-hidden="true">{mark.sign} </span>{pp(win - average)}<span className="sr-only">, {mark.text}</span>
                </td>
                <td className="hidden whitespace-nowrap px-2 text-[var(--dim)] 3xl:table-cell">{b.pickShift === null ? "—" : pp(b.pickShift)}</td>
                <td className="hidden px-2 text-[var(--dim)] lg:table-cell xl:hidden 3xl:table-cell">{b.updatedAt === null ? "—" : fullDate(b.updatedAt)}</td>
                </>}
                {extra.map(([key, , format]) => <td key={key} className="px-2">{format(b.style[key])}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ItemIcon({ item, value, faded = false }: { item: { name: string; iconUrl: string | null }; value: string; faded?: boolean }) {
  return (
    <span className="block w-11 text-center" title={`${item.name}: ${value}`}>
      <span className={`mx-auto block w-fit ${faded ? "opacity-45" : ""}`}><Portrait url={item.iconUrl} name={item.name} size="h-10 w-10" /></span>
      <span className="sr-only">{item.name}: </span>
      <span className="text-xs text-[var(--dim)]">{value}</span>
    </span>
  );
}

/** A build como o autor escreveu; as notas dele abrem ao tocar no item. */
function BuildPanel({ heroId, buildId, row, stats }: { heroId: number; buildId: number; row: BuildRow | undefined; stats: BuildStatsResponse | undefined }) {
  const query = useBuildDetail(heroId, buildId);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<{ key: string; item: BuildDetailItem } | null>(null);
  useEffect(() => { setNote(null); setCopied(false); }, [buildId]);
  const bought = new Map(stats?.items.map((i) => [i.itemId, i.bought]));
  const detail = query.data;
  return (
    <section aria-label="Build aberta" className="relative border border-[var(--border)] bg-[var(--surface)] p-4 xl:max-h-[48rem] xl:overflow-y-auto">
      <h3 className="text-lg font-extrabold leading-snug text-[var(--text)] [overflow-wrap:anywhere]">{detail?.name ?? row?.name ?? `Build #${buildId}`}</h3>
      <p className="text-sm text-[var(--dim)]">{row?.author ?? "Autor desconhecido"}{row?.updatedAt ? ` · atualizada em ${fullDate(row.updatedAt)}` : ""}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void copyText(String(buildId)).then(setCopied)} className="paper px-4 text-sm font-extrabold">{copied ? "ID copiado!" : `Copiar ID ${buildId}`}</button>
        <p className="min-w-0 flex-1 text-xs text-[var(--dim)]">No jogo, cola o ID na busca de builds do herói.</p>
      </div>
      {query.isPending ? <Message>Buscando os itens…</Message> : !detail?.available ? <Message>{detail?.error ?? "Não consegui buscar os itens dessa build agora."}</Message> : (
        <>
          {detail.description && <p className="mt-3 text-sm text-[var(--dim)] [overflow-wrap:anywhere]">{detail.description}</p>}
          {stats?.available && <p className="mt-3 text-xs text-[var(--dim)]">A porcentagem é em quantas partidas o item foi comprado. O ponto marca itens com nota do autor.</p>}
          <div className="mt-3 space-y-4">
            {detail.categories.map((c, ci) => (
              <div key={ci}>
                <h4 className="text-sm font-extrabold text-[var(--text)]">{c.name}</h4>
                {c.description && <p className="text-xs text-[var(--dim)] [overflow-wrap:anywhere]">{c.description}</p>}
                <ul className="mt-1.5 flex flex-wrap gap-x-1 gap-y-2">
                  {c.items.map((item, i) => {
                    const share = bought.get(item.itemId);
                    const icon = <ItemIcon item={item} value={share === undefined ? (stats?.available ? "<1%" : "") : whole(share)} faded={stats?.available && (share ?? 0) < 0.2} />;
                    const key = `${ci}:${i}`;
                    return (
                      <li key={key}>
                        {item.note ? (
                          <button type="button" aria-expanded={note?.key === key} onClick={() => setNote(note?.key === key ? null : { key, item })} className={`relative block rounded-lg ${note?.key === key ? "ring-2 ring-[var(--accent)]" : ""}`}>
                            {icon}<span aria-hidden="true" className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--surface)] bg-[var(--accent)]" />
                          </button>
                        ) : icon}
                      </li>
                    );
                  })}
                </ul>
                {note?.key.startsWith(`${ci}:`) && (
                  <p role="status" className="mt-2 border-l-2 border-[var(--accent)] pl-3 text-sm text-[var(--text)] [overflow-wrap:anywhere]"><strong>{note.item.name}:</strong> {note.item.note}</p>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

const STYLES: { title: string; rows: [keyof BuildStyle, string, (v: number) => string][] }[] = [
  { title: "Luta", rows: [["kda", "KDA", formatKda], ["kills", "Abates", decimal], ["deaths", "Mortes", decimal], ["assists", "Assistências", decimal], ["damagePerMin", "Dano em heróis/min", count], ["accuracy", "Precisão", rate], ["headshots", "Tiros na cabeça", rate]] },
  { title: "Farm", rows: [["soulsPerMin", "Almas/min", count], ["lastHits", "Last hits", count], ["denies", "Negadas", decimal], ["objectiveDamage", "Dano em objetivos", count], ["level", "Nível final", decimal], ["durationS", "Duração", (v) => formatBuyTime(v) ?? "—"]] },
  { title: "Resistência", rows: [["takenPerMin", "Dano recebido/min", count], ["healingPerMin", "Cura própria/min", count], ["mitigatedPerMin", "Dano evitado/min", count], ["maxHealth", "Vida máxima", count]] },
];

const Sub = ({ children, note }: { children: ReactNode; note?: string }) => (
  <div className="mb-2"><h4 className="text-sm font-extrabold text-[var(--text)]">{children}</h4>{note && <p className="text-xs text-[var(--dim)]">{note}</p>}</div>
);

function BuildAnalysis({ name, row, stats, average, style }: { name: string; row: BuildRow | undefined; stats: BuildStatsResponse; average: number; style: BuildStyle | null }) {
  const order = stats.items.filter((i) => i.bought >= 0.5 && i.avgBuyTimeS !== null).sort((a, b) => a.avgBuyTimeS! - b.avgBuyTimeS!);
  const key = keyItems(stats.items);
  // Contra heróis pouco vistos a taxa é ruído.
  const seen = stats.matchups.filter((m) => m.matches >= Math.max(30, stats.matches * 0.02)).sort((a, b) => b.winRate - a.winRate);
  const strong = seen.filter((m) => m.winRate > stats.winRate).slice(0, 4);
  const weak = seen.filter((m) => m.winRate < stats.winRate).slice(-4).reverse();
  return (
    <>
      <h3 className="heading text-[var(--text)] [overflow-wrap:anywhere]">{name} nas partidas</h3>
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-[var(--dim)]">
        {[[count(stats.matches), "partidas"], ...(row ? [[count(row.players), "jogadores"]] : []), [rate(stats.winRate), "de vitórias"], [pp(stats.winRate - average), "contra a média"]].map(([v, l]) => (
          <span key={l}><strong className="text-lg text-[var(--text)]">{v}</strong> {l}</span>
        ))}
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-2 lg:grid-cols-2 3xl:grid-cols-3">
        <Panel title="Compras">
          {order.length === 0 ? <Message>Sem compras registradas nesse recorte.</Message> : (
            <>
              <Sub note="Itens comprados em pelo menos metade das partidas, com o minuto médio da compra.">Na ordem em que compram</Sub>
              <ul className="flex flex-wrap gap-x-1 gap-y-2">{order.map((i) => <li key={i.itemId}><ItemIcon item={i} value={formatBuyTime(i.avgBuyTimeS) ?? "—"} /></li>)}</ul>
            </>
          )}
          {key.length > 0 && (
            <div className="mt-5">
              <Sub note="Vitórias de quem comprou contra quem não comprou. Item caro costuma sair em jogo já ganho, então não é prova.">Itens que mais acompanham vitória</Sub>
              <ul>
                {key.map((i) => (
                  <li key={i.itemId} className="flex items-center gap-3 border-t border-[var(--border)] py-2">
                    <Portrait url={i.iconUrl} name={i.name} />
                    <span className="min-w-0 flex-1 text-sm font-bold text-[var(--text)]">{i.name}<span className="block text-xs font-normal text-[var(--dim)]">comprado em {whole(i.bought)}</span></span>
                    <span className="text-right text-sm font-bold text-[var(--text)]">{pp(i.gain)}<span className="block text-xs font-normal text-[var(--dim)]">{rate(i.winWith)} com · {rate(i.winWithout!)} sem</span></span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Panel title="Habilidades e jogadores">
          <SkillOrder stats={stats} />
          {stats.players.length > 0 && (
            <div className="mt-5">
              <Sub>Quem mais joga com ela</Sub>
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {stats.players.map((p) => (
                  <li key={p.accountId} className="flex min-w-0 items-center gap-2 border-t border-[var(--border)] py-1.5 text-sm">
                    <Portrait url={p.avatarUrl} name={p.name} size="h-7 w-7" />
                    <span className="min-w-0 flex-1 truncate font-bold text-[var(--text)]">{p.name}</span>
                    <span className="text-[var(--dim)]">{count(p.matches)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
        <Panel title="Confrontos" note="Vitórias contra cada herói, comparadas com a média desta build.">
          {seen.length === 0 ? <Message>Poucas partidas para comparar confrontos.</Message> : (
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 3xl:grid-cols-1">
              {([["Vai bem contra", strong], ["Sofre contra", weak]] as const).map(([title, list]) => list.length > 0 && (
                <div key={title}>
                  <Sub>{title}</Sub>
                  <ul>
                    {list.map((m) => {
                      const mark = MARK[verdict(m.winRate, m.matches, stats.winRate)];
                      return (
                        <li key={m.heroId} className="flex items-center gap-3 border-t border-[var(--border)] py-2">
                          <Portrait url={m.iconUrl} name={m.name} />
                          <span className="min-w-0 flex-1 text-sm font-bold text-[var(--text)]">{m.name}<span className="block text-xs font-normal text-[var(--dim)]">{count(m.matches)} partidas</span></span>
                          <span className="text-right text-sm font-bold text-[var(--text)]">{rate(m.winRate)}<span className={`block text-xs font-semibold ${mark.color}`}><span aria-hidden="true">{mark.sign} </span>{pp(m.winRate - stats.winRate)}<span className="sr-only">, {mark.text}</span></span></span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
      <Panel title="Estilo de jogo" note="Média por partida e a diferença para o conjunto das builds do herói.">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
          {row && style && STYLES.map((group) => (
            <div key={group.title}>
              <Sub>{group.title}</Sub>
              <dl>
                {group.rows.map(([id, label, format]) => (
                  <div key={id} className="flex items-baseline gap-2 border-t border-[var(--border)] py-1.5 text-sm">
                    <dt className="flex-1 text-[var(--dim)]">{label}</dt>
                    <dd className="font-bold text-[var(--text)]">{format(row.style[id])}</dd>
                    <dd className="w-16 text-right text-xs text-[var(--dim)]">{style[id] > 0 ? `${((row.style[id] / style[id] - 1) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }).replace("-", "−")}%` : "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          <div>
            <Sub>Por duração da partida</Sub>
            <dl>
              {stats.durations.filter((d) => d.matches > 0).map((d) => (
                <div key={d.fromMin} className="flex items-baseline gap-2 border-t border-[var(--border)] py-1.5 text-sm">
                  <dt className="flex-1 text-[var(--dim)]">{d.fromMin === 0 ? `Menos de ${d.toMin} min` : d.toMin === null ? `Mais de ${d.fromMin} min` : `${d.fromMin} a ${d.toMin} min`}</dt>
                  <dd className="text-xs text-[var(--dim)]">{count(d.matches)} partidas</dd>
                  <dd className="w-14 text-right font-bold text-[var(--text)]">{d.matches >= 20 ? rate(d.winRate) : "—"}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Panel>
      <SoulCurve souls={stats.souls} />
    </>
  );
}

const signed = (v: number): string =>
  `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }).replace("-", "−")}%`;

function SoulCurve({ souls }: { souls: BuildStatsResponse["souls"] }) {
  const gaps = soulGaps(souls);
  return (
    <Panel title="Almas ao longo da partida" note="Quanto a mais ou a menos de almas em cada minuto, contra a média de todos com o herói. A linha tracejada é a média.">
      {gaps.length < 3 ? <Message>Poucas partidas para desenhar a curva.</Message> : (
        <LineChart
          title="Almas contra a média do herói"
          points={gaps.map((g) => ({ label: `${g.minute} min`, at: g.minute, value: g.gap, note: `${count(g.build)} almas, média ${count(g.hero)}` }))}
          format={signed} ticks={gapTicks(gaps.map((g) => g.gap))} reference={{ value: 0, label: "média" }} height={220}
        />
      )}
    </Panel>
  );
}

const SIDES = [["melhores", "Que vencem mais"], ["piores", "Que vencem menos"]] as const;

function ItemGaps({ items }: { items: BuildItemGap[] }) {
  const [side, setSide] = useState<(typeof SIDES)[number][0]>("melhores");
  const list = side === "melhores" ? items.filter((i) => i.gain > 0) : items.filter((i) => i.gain < 0).reverse();
  return (
    <Panel
      title="Itens que separam as builds"
      note="Vitórias das builds da lista que trazem o item contra as que não trazem. Mostra o que anda junto, não prova que o item faz ganhar."
      right={<Choice label="Builds" value={side} options={SIDES} onChange={setSide} />}
    >
      {list.length === 0 ? <Message>Nenhum item separa as builds nesse recorte.</Message> : (
        <ol>
          {list.slice(0, 8).map((i) => (
            <li key={i.itemId} className="flex items-center gap-3 border-t border-[var(--border)] py-2">
              <Portrait url={i.iconUrl} name={i.name} />
              <span className="min-w-0 flex-1 text-sm font-bold text-[var(--text)]">{i.name}<span className="block text-xs font-normal text-[var(--dim)]">em {i.builds} builds</span></span>
              <span className="text-right text-sm font-bold text-[var(--text)]">{pp(i.gain)}<span className="block text-xs font-normal text-[var(--dim)]">{whole(i.share)} das partidas</span></span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function SkillOrder({ stats }: { stats: BuildStatsResponse }) {
  const { skillOrder: order, firstPoints } = stats;
  if (!order) return <Message>Não há uma ordem de habilidades que a maioria siga nesse recorte.</Message>;
  return (
    <>
      <Sub note={`Seguida em ${whole(order.share)} das partidas, com ${rate(order.winRate)} de vitórias.`}>Ordem de habilidades mais comum</Sub>
      <ul className="space-y-1">
        {order.abilities.map((a) => {
          const at = order.points.flatMap((id, i) => (id === a.id ? [i + 1] : []));
          return (
            <li key={a.id} className="flex items-center gap-1">
              <img src={a.iconUrl ?? undefined} alt="" title={a.name} loading="lazy" className="mr-1 h-7 w-7 shrink-0 object-contain" />
              <span className="sr-only">{a.name}: pontos {at.join(", ")}</span>
              <span aria-hidden="true" className="grid min-w-0 flex-1 gap-1" style={{ gridTemplateColumns: `repeat(${order.points.length}, minmax(0, 1fr))` }}>
                {order.points.map((id, i) => (
                  <span key={i} className={`flex h-7 items-center justify-center rounded-lg text-xs font-extrabold ${id === a.id ? "bg-[var(--accent)] text-[var(--on-status)]" : "bg-[var(--surface)]"}`}>{id === a.id ? i + 1 : ""}</span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {firstPoints && <p className="mt-2 text-sm text-[var(--dim)]">{whole(firstPoints.share)} seguem os 4 primeiros pontos escritos pelo autor.</p>}
    </>
  );
}

function Scatter({ builds, average, openId, onOpen }: { builds: BuildRow[]; average: number; openId: number; onOpen: (id: number) => void }) {
  const [ref, width] = useWidth();
  const [over, setOver] = useState<number | null>(null);
  const height = 320;
  const left = 44, right = 14, top = 12, bottom = height - 40;
  const wins = builds.map(winRate);
  const yTicks = niceTicks(Math.min(average, ...wins), Math.max(average, ...wins));
  const yLow = yTicks[0]!, yHigh = yTicks[yTicks.length - 1]!;
  const low = Math.min(...builds.map((b) => b.matches)) * 0.9, high = Math.max(...builds.map((b) => b.matches)) * 1.15;
  const x = (n: number) => left + ((Math.log(n) - Math.log(low)) / (Math.log(high) - Math.log(low))) * (width - left - right);
  const y = (v: number) => bottom - ((v - yLow) / (yHigh - yLow || 1)) * (bottom - top);
  const shown = builds.find((b) => b.buildId === (over ?? openId));

  /** A marca mais próxima do ponteiro, até 24 px. */
  function nearest(e: { clientX: number; clientY: number; currentTarget: SVGSVGElement }): number | null {
    const box = e.currentTarget.getBoundingClientRect();
    let best: number | null = null, far = 24;
    for (const b of builds) {
      const d = Math.hypot(x(b.matches) - (e.clientX - box.left), y(winRate(b)) - (e.clientY - box.top));
      if (d < far) { far = d; best = b.buildId; }
    }
    return best;
  }
  return (
    <div ref={ref} className="min-w-0">
      <p className="mb-2 flex flex-wrap gap-x-4 text-xs text-[var(--dim)]">
        <span><span aria-hidden="true" className="text-[var(--green)]">▲</span> acima da média</span><span><span aria-hidden="true">●</span> dentro da margem</span><span><span aria-hidden="true" className="text-[var(--red)]">▼</span> abaixo da média</span>
      </p>
      {width > 0 ? (
        <svg
          width={width} height={height} role="img" aria-label="Partidas e taxa de vitória de cada build. Os mesmos números estão na tabela de builds."
          onPointerMove={(e) => setOver(nearest(e))} onPointerLeave={() => setOver(null)}
          onClick={(e) => { const id = nearest(e); if (id !== null) onOpen(id); }}
          className={`block ${over === null ? "" : "cursor-pointer"}`}
        >
          {yTicks.map((t) => <g key={t}><line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke="var(--border)" opacity={0.6} /><text x={left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--dim)">{whole(t)}</text></g>)}
          {logTicks(low, high).filter((_, i, all) => all.length <= width / 60 || i % 2 === 0).map((t) => <text key={t} x={x(t)} y={bottom + 16} textAnchor="middle" fontSize={11} fill="var(--dim)">{count(t)}</text>)}
          <text x={(left + width - right) / 2} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--dim)">Partidas (cada marca do eixo vale 2 a 2,5 vezes a anterior)</text>
          <line x1={left} x2={width - right} y1={y(average)} y2={y(average)} stroke="var(--sapphire)" strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round" />
          {[...builds].sort((a, b) => Number(a.buildId === shown?.buildId) - Number(b.buildId === shown?.buildId)).map((b) => {
            const v = verdict(winRate(b), b.matches, average);
            const active = b.buildId === shown?.buildId;
            const r = active ? 8 : 5.5;
            const d = v === "acima" ? `M0 ${-r}L${r} ${r * 0.8}H${-r}Z` : v === "abaixo" ? `M0 ${r}L${r} ${-r * 0.8}H${-r}Z` : `M${-r * 0.85} 0a${r * 0.85} ${r * 0.85} 0 1 0 ${r * 1.7} 0a${r * 0.85} ${r * 0.85} 0 1 0 ${-r * 1.7} 0`;
            return <path key={b.buildId} d={d} transform={`translate(${x(b.matches)} ${y(winRate(b))})`} fill={v === "acima" ? "var(--green)" : v === "abaixo" ? "var(--red)" : "var(--dim)"} stroke={active ? "var(--text)" : "var(--bg)"} strokeWidth={2} />;
          })}
        </svg>
      ) : <div style={{ height }} />}
      <p className="min-h-10 text-sm text-[var(--dim)] [overflow-wrap:anywhere]">{shown && <><strong className="text-[var(--text)]">{shown.name}</strong> · {count(shown.matches)} partidas · {rate(winRate(shown))} de vitórias</>}</p>
    </div>
  );
}
