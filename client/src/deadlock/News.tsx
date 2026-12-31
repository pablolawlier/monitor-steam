// Novidades: movimento do jogo, patches e avisos no Discord.

import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { HeroRosterHero } from "../api";
import { Link } from "../router";
import { authAlerts, type AlertStatus } from "../auth";
import { BarChart, LineChart } from "./charts";
import { byHero } from "./playerStats";
import { Message, Panel, Portrait, Tile, count, heroPath } from "./parts";
import { heroPatches, newsTitle, translateNews, type HeroPatch } from "./patchNotes";
import { useHeroRoster, useNews, usePlayer, usePulse } from "./queries";

const dayLabel = (day: string): string => day.slice(5).split("-").reverse().join("/");

export function News({ steamId }: { steamId: string }) {
  const pulse = usePulse();
  const news = useNews();
  // Dicionário grande, só desta tela; sem ele o texto aparece em inglês.
  const phrases = useQuery({ queryKey: ["news-pt"], queryFn: () => import("./newsPt").then((m) => m.NEWS_PT), staleTime: Infinity, retry: 1 });
  const player = usePlayer(steamId).data;
  const roster = useHeroRoster().data;
  // Os cinco heróis que a pessoa mais jogou nas últimas 200 partidas.
  const myHeroes = useMemo(() => {
    const heroes = new Map(roster?.heroes.map((h) => [h.heroId, h]));
    return byHero(player?.matches.slice(0, 200) ?? []).slice(0, 5).flatMap((h) => heroes.get(h.heroId) ?? []);
  }, [player, roster]);
  const changes = useMemo(() => {
    const names = roster?.heroes.map((h) => h.name) ?? [];
    return myHeroes.map((hero) => ({ hero, patches: heroPatches(news.data?.items ?? [], hero.name, names, phrases.data) }));
  }, [myHeroes, roster, news.data, phrases.data]);
  const data = pulse.data;
  return (
    <div className="space-y-4">
      {pulse.isPending ? <Message>Medindo o movimento do jogo…</Message> : data?.available ? (
        <>
          {data.concurrent && (
            <div className="grid grid-cols-2 gap-3">
              <Tile value={count(data.concurrent.current)} label="jogando agora" note={`Steam, ${new Date(data.concurrent.asOf).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`} />
              <Tile value={count(data.concurrent.peak24h)} label="pico do dia" note="Steam" />
            </div>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Panel title="Partidas por dia" note="Partidas que a API comunitária registrou. A cobertura varia, então uma queda pode ser do registro, não do jogo.">
              <BarChart title="Partidas registradas por dia" points={data.matchesPerDay.map((d) => ({ label: dayLabel(d.day), value: d.matches }))} format={count} />
            </Panel>
            <Panel title="Pico de jogadores por dia" note="Guardado pelo Monitor Steam uma vez por dia: a Steam não informa o passado.">
              {data.peaks.length < 2 ? <Message>O gráfico aparece a partir do segundo dia de coleta.</Message> : (
                <LineChart title="Pico de jogadores por dia" points={data.peaks.map((d) => ({ label: dayLabel(d.day), value: d.peak }))} format={count} />
              )}
            </Panel>
          </div>
        </>
      ) : <Message>{data?.error ?? "Não consegui medir o movimento do jogo agora."}</Message>}

      {news.data && !phrases.isPending && changes.length > 0 && (
        <Panel title="O que mudou nos seus heróis" note="Os heróis que você mais jogou nas últimas partidas e a mudança mais recente de cada um.">
          <ul className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2 3xl:grid-cols-3">
            {changes.map(({ hero, patches }) => <HeroChanges key={hero.heroId} hero={hero} patches={patches} />)}
          </ul>
        </Panel>
      )}

      <Panel title="Patches e notícias oficiais" note="Do fórum do Deadlock e da Steam, traduzidas pelo Monitor Steam. Frases novas podem aparecer em inglês até serem traduzidas.">
        {news.isPending || phrases.isPending ? <Message>Buscando novidades…</Message> : !news.data ? <Message>Não consegui buscar as novidades agora.</Message> : (
          <ul className="grid grid-cols-1 items-start gap-2 xl:grid-cols-2 3xl:grid-cols-3">
            {news.data.items.map((item, i) => {
              const mentions = changes.filter((c) => c.patches.some((p) => p.id === item.id)).map((c) => c.hero.name);
              return (
                <li key={item.id} className="has-[details[open]]:col-span-full">
                  <details open={i === 0} className="rounded-xl bg-[var(--surface-2)] px-4 py-3">
                    <summary className="cursor-pointer text-sm font-extrabold text-[var(--text)]">
                      {newsTitle(item.title)}
                      <span className="ml-2 text-xs font-semibold text-[var(--dim)]">
                        {new Date(item.date).toLocaleDateString("pt-BR")}{item.kind === "balance" ? " · mudança de jogo" : ""}
                      </span>
                      {mentions.length > 0 && <span className="mt-1 block text-xs font-bold text-[var(--accent)]">Cita heróis que você joga: {mentions.join(", ")}</span>}
                    </summary>
                    <p className="mt-3 max-h-96 max-w-[110ch] overflow-y-auto whitespace-pre-line break-words text-sm leading-relaxed text-[var(--dim)]">{translateNews(item.text, phrases.data ?? {}) || "Sem texto no resumo."}</p>
                    <a href={item.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-9 items-center text-sm link">Abrir original</a>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <Alerts />
    </div>
  );
}

function HeroChanges({ hero, patches }: { hero: HeroRosterHero; patches: HeroPatch[] }) {
  const [latest, ...older] = patches;
  return (
    <li className="min-w-0 rounded-xl bg-[var(--surface-2)] p-4">
      <Link to={heroPath(hero)} className="flex min-h-11 items-center gap-3">
        <Portrait url={hero.iconUrl} name={hero.name} size="h-11 w-11" />
        <span className="font-extrabold text-[var(--text)]">{hero.name}</span>
      </Link>
      {latest ? <PatchChanges patch={latest} /> : <p className="mt-2 text-sm text-[var(--dim)]">Sem mudanças nos últimos patches.</p>}
      {older.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-1 text-sm font-bold text-[var(--accent)]">Mudanças anteriores ({older.length} {older.length === 1 ? "patch" : "patches"})</summary>
          {older.map((patch) => <PatchChanges key={patch.id} patch={patch} />)}
        </details>
      )}
    </li>
  );
}

function PatchChanges({ patch }: { patch: HeroPatch }) {
  const changes = patch.lines.filter((l) => !l.fix);
  const fixes = patch.lines.filter((l) => l.fix);
  const list = (lines: HeroPatch["lines"]) => (
    <ul className="mt-1.5 space-y-1.5 text-sm leading-snug text-[var(--dim)]">
      {lines.map((line, i) => (
        <li key={i} className="break-words">{line.ability && <strong className="text-[var(--text)]">{line.ability}: </strong>}{line.text}</li>
      ))}
    </ul>
  );
  return (
    <div className="mt-2">
      <p className="text-xs font-semibold text-[var(--dim)]">
        <a href={patch.url} target="_blank" rel="noreferrer" className="link">Patch de {new Date(patch.date).toLocaleDateString("pt-BR")}</a>
        {patch.partial && " · prévia cortada, pode faltar mudança"}
      </p>
      {changes.length > 0 && list(changes)}
      {fixes.length > 0 && (changes.length === 0 ? <><p className="mt-1.5 text-sm font-bold text-[var(--text)]">Só correções de bug</p>{list(fixes)}</> : (
        <details className="mt-1.5">
          <summary className="cursor-pointer py-1 text-sm font-semibold text-[var(--text)]">{fixes.length} {fixes.length === 1 ? "correção" : "correções"} de bug</summary>
          {list(fixes)}
        </details>
      ))}
    </div>
  );
}

function Alerts() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["alerts"], queryFn: () => authAlerts("get"), staleTime: Infinity, refetchOnWindowFocus: false });
  return (
    <Panel title="Avisos no Discord" note="Uma vez por dia, à noite. No Discord: Configurações do canal → Integrações → Webhooks → Copiar URL. O endereço é guardado no servidor e não aparece mais aqui.">
      {query.data ? <AlertsForm key={JSON.stringify(query.data)} status={query.data} onChange={(s) => client.setQueryData(["alerts"], s)} /> : (
        <Message>{query.isPending ? "Buscando seus avisos…" : "Não consegui buscar seus avisos agora."}</Message>
      )}
    </Panel>
  );
}

function AlertsForm({ status, onChange }: { status: AlertStatus; onChange: (status: AlertStatus) => void }) {
  const [webhook, setWebhook] = useState("");
  const [news, setNews] = useState(status.configured ? status.news : true);
  const [rank, setRank] = useState(status.configured ? status.rank : true);
  const [weekly, setWeekly] = useState(status.configured ? status.weekly : true);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  async function run(action: "save" | "remove") {
    setState({ busy: true, error: "" });
    try {
      onChange(await authAlerts(action, { webhook, news, rank, weekly }));
      setState({ busy: false, error: "" });
    } catch (e) {
      setState({ busy: false, error: e instanceof Error ? e.message : "Não consegui salvar agora." });
    }
  }
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); void run("save"); }} className="max-w-2xl space-y-3">
      <p className="text-sm font-bold text-[var(--text)]">{status.configured ? "Conectado." : "Ainda não conectado."}</p>
      <label className="block text-sm font-bold text-[var(--text)]">
        {status.configured ? "Trocar webhook (opcional)" : "URL do webhook"}
        <input type="password" autoComplete="off" value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder="https://discord.com/api/webhooks/…" className="mt-1 w-full field rounded-xl px-4 py-2.5 text-sm text-[var(--text)]" />
      </label>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--text)]">
        <label className="flex items-center gap-2"><input type="checkbox" checked={news} onChange={(e) => setNews(e.target.checked)} />Patch ou notícia nova</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={rank} onChange={(e) => setRank(e.target.checked)} />Meu rank mudou</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} />Resumo da semana</label>
      </div>
      <p className="max-w-[70ch] text-sm text-[var(--dim)]">O resumo chega na segunda à noite, com partidas, vitórias, rank e metas do perfil ativo, de segunda a domingo. O primeiro, da última semana completa, chega já na próxima noite.</p>
      {state.error && <p role="alert" className="text-sm font-semibold text-[var(--red)]">{state.error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={state.busy} className="paper px-5 text-sm font-extrabold disabled:opacity-60">Salvar</button>
        {status.configured && <button type="button" disabled={state.busy} onClick={() => void run("remove")} className="rounded-xl bg-[var(--surface-2)] px-5 text-sm font-extrabold text-[var(--text)]">Desconectar</button>}
      </div>
    </form>
  );
}
