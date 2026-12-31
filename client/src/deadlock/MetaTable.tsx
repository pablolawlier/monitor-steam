// Meta: todos os heróis no recorte escolhido, com tendência e os seus números.

import { useMemo, useState } from "react";
import type { HeroRosterHero } from "../api";
import { Link } from "../router";
import { Sparkline } from "./charts";
import { usePicks } from "./HeroPicks";
import { byHero, filterMatches } from "./playerStats";
import { Choice, Message, MetaFilterBar, Panel, Portrait, count, heroPath, pct } from "./parts";
import { useHeroRoster, useMetaFilter, usePlayer, useTrends } from "./queries";

const SORTS = [["vitoria", "Mais vitórias"], ["escolha", "Mais escolhidos"], ["ban", "Mais banidos"], ["alta", "Em alta"], ["voce", "Mais jogados por você"]] as const;
type Sort = (typeof SORTS)[number][0];

export function MetaTable({ steamId }: { steamId: string }) {
  const filter = useMetaFilter();
  const rosterQuery = useHeroRoster(filter);
  const trends = useTrends().data;
  const player = usePlayer(steamId).data;
  const [sort, setSort] = useState<Sort>("vitoria");
  const roster = rosterQuery.data;

  const rows = useMemo(() => {
    const trendBy = new Map(trends?.heroes.map((h) => [h.heroId, h.winRate]));
    const mineBy = new Map(
      player?.available ? byHero(filterMatches(player.matches, player.season.start, "todas")).map((h) => [h.heroId, h]) : [],
    );
    const list = (roster?.heroes ?? []).map((hero) => {
      const trend = trendBy.get(hero.heroId) ?? [];
      const last = trend[trend.length - 1];
      const previous = trend[trend.length - 2];
      return { hero, trend, change: last != null && previous != null ? last - previous : null, mine: mineBy.get(hero.heroId) };
    });
    const by: Record<Sort, (r: (typeof list)[number]) => number> = {
      vitoria: (r) => r.hero.winRate,
      escolha: (r) => r.hero.pickRate,
      ban: (r) => r.hero.banRate ?? 0,
      alta: (r) => r.change ?? -1,
      voce: (r) => r.mine?.matches ?? 0,
    };
    return list.sort((a, b) => by[sort](b) - by[sort](a));
  }, [roster, trends, player, sort]);

  // As mesmas sugestões de Meu jogo → Com quem jogar, para não haver duas respostas.
  const { picks: suggested, heroes, rank } = usePicks(player);
  const picks = suggested?.play ?? [];

  const moved = rows.filter((r) => r.change !== null).sort((a, b) => b.change! - a.change!);
  const movers = [
    { title: "Subiram na semana", list: moved.filter((r) => r.change! > 0).slice(0, 3) },
    { title: "Caíram na semana", list: moved.filter((r) => r.change! < 0).slice(-3).reverse() },
  ];

  return (
    <div className="space-y-4">
      <MetaFilterBar />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-4 xl:grid-cols-[minmax(0,1fr)_18rem] 3xl:grid-cols-[minmax(0,1fr)_26rem]">
      {/* No PC os destaques ficam ao lado da tabela; só acompanham a rolagem se couberem na altura. */}
      <aside aria-label="Destaques" className={`min-w-0 space-y-4 xl:order-last xl:[@media(min-height:56rem)]:sticky xl:[@media(min-height:56rem)]:top-4 ${picks.length === 0 ? "hidden xl:block" : ""}`}>
        {picks.length > 0 && (
          <Panel
            title="Boas escolhas para você agora"
            note={<>{rank ? `No seu rank, ${rank}` : "Em todos os ranks"}, sem mudar com os filtros. <Link to="/deadlock?ver=herois" className="link">Ver com quem jogar</Link></>}
          >
            <ul className="grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
              {picks.map((p) => (
                <HeroLine key={p.heroId} hero={heroes.get(p.heroId)!} note={`chance estimada: ${Math.round(p.estimate * 100)}%`} />
              ))}
            </ul>
          </Panel>
        )}
        {movers.map(({ title, list }, i) => list.length > 0 && (
          <div key={title} className="hidden xl:block">
            <Panel title={title} note={i === 0 ? "Última semana completa contra a anterior, em todos os ranks." : undefined}>
              <ul className="grid gap-2">
                {list.map(({ hero, change, trend }) => (
                  <HeroLine key={hero.heroId} hero={hero} note={`${changeText(change!)} · ${pct(trend[trend.length - 1]!)} de vitórias`} />
                ))}
              </ul>
            </Panel>
          </div>
        ))}
      </aside>
      <Panel
        title="Heróis no recorte"
        note={roster?.available ? `Desde ${new Date(roster.windowStart ?? 0).toLocaleDateString("pt-BR")}. A tendência mostra as vitórias por semana da temporada, em todos os ranks.` : undefined}
        right={<Choice label="Ordenar" value={sort} options={SORTS} onChange={setSort} />}
      >
        {rosterQuery.isPending ? <Message>Buscando os números…</Message> : !roster?.available ? <Message>{roster?.error ?? "Não consegui buscar os números agora."}</Message> : (
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <table className="w-full text-sm">
              <thead className="text-xs text-[var(--dim)]">
                <tr className="text-right">
                  <th className="pb-2 text-left font-semibold">Herói</th>
                  <th className="pb-2 pl-3 font-semibold">Vitórias</th>
                  <th className="pb-2 pl-3 font-semibold">Escolha</th>
                  <th className="hidden pb-2 pl-3 font-semibold sm:table-cell">Ban</th>
                  <th className="hidden pb-2 pl-3 font-semibold sm:table-cell">Tendência</th>
                  <th className="pb-2 pl-3 font-semibold">Você</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ hero, trend, change, mine }) => (
                  <tr key={hero.heroId} className="border-t border-[var(--border)] text-right text-[var(--text)]">
                    <th scope="row" className="py-1.5 text-left font-bold">
                      <Link to={heroPath(hero)} className="flex min-h-9 items-center gap-2 hover:underline"><Portrait url={hero.iconUrl} name={hero.name} size="h-8 w-8" />{hero.name}</Link>
                    </th>
                    <td className="pl-3 font-bold">{pct(hero.winRate)}{hero.matches < 1000 && <span className="block text-xs font-normal text-[var(--dim)]">só {count(hero.matches)}</span>}</td>
                    <td className="pl-3 text-[var(--dim)]">{pct(hero.pickRate)}</td>
                    <td className="hidden pl-3 text-[var(--dim)] sm:table-cell">{hero.banRate === null ? "—" : pct(hero.banRate)}</td>
                    <td className="hidden whitespace-nowrap pl-3 text-[var(--dim)] sm:table-cell">
                      <Sparkline values={trend} />
                      <span className="ml-2 inline-block w-20 text-xs">{change === null ? "—" : changeText(change)}</span>
                    </td>
                    <td className="pl-3">{mine ? <>{pct(mine.winRate)}<span className="block text-xs text-[var(--dim)]">{mine.matches} part.</span></> : <span className="text-[var(--dim)]">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      </div>
    </div>
  );
}

const changeText = (change: number): string =>
  `${change >= 0 ? "▲" : "▼"} ${(Math.abs(change) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.`;

function HeroLine({ hero, note }: { hero: HeroRosterHero; note: string }) {
  return (
    <li>
      <Link to={heroPath(hero)} className="flex items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 py-2.5 hover:bg-[var(--border)]">
        <Portrait url={hero.iconUrl} name={hero.name} />
        <span className="text-sm font-bold text-[var(--text)]">{hero.name}<span className="block text-xs font-semibold text-[var(--dim)]">{note}</span></span>
      </Link>
    </li>
  );
}
