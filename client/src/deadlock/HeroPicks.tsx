// Com quem jogar: heróis para a pessoa agora, no rank dela.

import { useMemo, useState } from "react";
import type { PlayerResponse } from "../../../shared/deadlock";
import type { HeroRosterHero } from "../api";
import { Link } from "../router";
import { Message, Panel, Portrait, count, heroPath, pct } from "./parts";
import { MIN_MINE, pickHeroes, type Pick } from "./picks";
import { useHeroRoster, useRankHeroes } from "./queries";

const whole = (value: number): string => `${Math.round(value * 100)}%`;

/** As sugestões da pessoa; `null` enquanto falta algum dos dados. */
export function usePicks(player: PlayerResponse | undefined) {
  const [now] = useState(() => Date.now() / 1000);
  const tier = player?.badge ? Math.floor(player.badge / 10) : 0;
  const query = useRankHeroes(tier, player !== undefined);
  const roster = useHeroRoster();
  const heroes = useMemo(() => new Map((roster.data?.heroes ?? []).map((h) => [h.heroId, h])), [roster.data]);
  const picks = useMemo(() => {
    if (!player?.available || !query.data?.available || heroes.size === 0) return null;
    return pickHeroes(player.matches, query.data.heroes.filter((h) => heroes.has(h.heroId)), now);
  }, [player, query.data, heroes, now]);
  return {
    picks,
    heroes,
    rank: player?.tiers.find((t) => t.tier === tier)?.name ?? null,
    pending: query.isPending || roster.isPending,
    error: query.data?.error ?? roster.data?.error ?? null,
  };
}

export function HeroPicks({ player }: { player: PlayerResponse }) {
  const { picks, heroes, rank, pending, error } = usePicks(player);
  if (!picks) return <Message>{pending ? "Comparando seus heróis com o seu rank…" : error ?? "Não consegui montar as sugestões agora."}</Message>;
  const where = rank ? `no ${rank}` : "em todos os ranks";
  const list = (items: Pick[], { big = false, untested = false } = {}) => (
    <ul className={`grid gap-2 ${big ? "md:grid-cols-3" : ""}`}>
      {items.map((p) => <PickLine key={p.heroId} pick={p} hero={heroes.get(p.heroId)!} where={where} big={big} untested={untested} />)}
    </ul>
  );
  return (
    <>
      <Panel
        title="Joga com eles agora"
        note={`Chance de vitória estimada: junta as suas partidas, com as recentes valendo mais, e o desempenho do herói ${where} nos últimos 30 dias.${picks.play.length > 0 ? ` Sua média: ${whole(picks.average)}.` : ""}`}
      >
        {picks.play.length > 0 ? list(picks.play, { big: true }) : (
          <Message>Precisa de pelo menos {MIN_MINE} partidas com um herói nos últimos 90 dias. Enquanto isso, olha os heróis fortes abaixo.</Message>
        )}
      </Panel>
      <div className="grid items-start gap-x-10 gap-y-4 lg:grid-cols-2">
        <Panel title="Vale testar" note="Os que mais ganham entre os heróis que você quase não joga. O número é de todo mundo, não seu: nas primeiras partidas é normal ganhar menos.">
          {picks.tryOut.length > 0 ? list(picks.tryOut, { untested: true }) : <Message>Você já joga os heróis mais fortes do momento.</Message>}
        </Panel>
        {picks.avoid.length > 0 && (
          <Panel title="Dá um tempo com eles" note="Abaixo da sua média com os heróis que você joga.">
            {list(picks.avoid)}
          </Panel>
        )}
      </div>
      {!rank && <p className="text-sm text-[var(--dim)]">Você ainda não tem rank: a comparação usa as partidas de todos os ranks.</p>}
    </>
  );
}

function PickLine({ pick, hero, where, big, untested }: { pick: Pick; hero: HeroRosterHero; where: string; big: boolean; untested: boolean }) {
  return (
    <li>
      <Link to={heroPath(hero)} className={`flex h-full items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 hover:bg-[var(--border)] ${big ? "py-4" : "py-2.5"}`}>
        <Portrait url={hero.iconUrl} name={hero.name} size={big ? "h-16 w-16" : "h-10 w-10"} />
        <span className="min-w-0 flex-1">
          <span className={`block font-bold text-[var(--text)] ${big ? "text-lg" : "text-sm"}`}>{hero.name}</span>
          <span className="block text-xs font-semibold text-[var(--dim)]">
            {pick.matches > 0 ? `você ganhou ${pick.wins} de ${count(pick.matches)} em 90 dias` : "você não jogou em 90 dias"}
          </span>
          {!untested && <span className="block text-xs font-semibold text-[var(--dim)]">{pct(pick.meta)} de vitórias {where}</span>}
        </span>
        <span className="shrink-0 text-right">
          <span className={`wide block font-extrabold text-[var(--text)] ${big ? "text-3xl" : "text-xl"}`}>{untested ? pct(pick.meta) : whole(pick.estimate)}</span>
          <span className="block text-xs text-[var(--dim)]">{untested ? where : "estimado"}</span>
        </span>
      </Link>
    </li>
  );
}
