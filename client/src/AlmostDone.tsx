// Quase prontas: os jogos mais fáceis de fechar em toda a biblioteca.
//
// Primeiro lê só "quantas de quantas" de cada jogo, em lotes, e guarda no
// navegador; depois busca os detalhes dos poucos que estão perto do fim.

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getAchievementsHub, getAchievementsProgress, loadAchievementsProgress, saveAchievementsProgress,
  type DashboardGame, type HubAchievement,
} from "./api";
import { closestGames, difficulty, gamesToRead, rankAlmostDone, type AlmostGame } from "./achievementMath";
import { CapsuleThumb, SectionTitle } from "./ui";

const BATCH = 40;
const SHOWN = 3;

/** 0,37% / 12,5% — duas casas quando é raro (< 1%), uma casa no resto. */
export function formatGlobalPct(pct: number): string {
  return `${pct.toLocaleString("pt-BR", {
    minimumFractionDigits: pct < 1 ? 2 : 1,
    maximumFractionDigits: 2,
  })}%`;
}

export function AchIcon({ achievement, size = "h-12 w-12" }: { achievement: HubAchievement; size?: string }) {
  const url = achievement.achieved ? achievement.iconUrl : achievement.iconGrayUrl ?? achievement.iconUrl;
  if (!url) {
    return (
      <span
        className={`${size} flex shrink-0 items-center justify-center rounded-xl bg-[var(--surface-2)] text-lg font-bold text-[var(--dim)]`}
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

export function AlmostDone({ games, steamId, apiKey }: { games: DashboardGame[]; steamId: string; apiKey?: string }) {
  const played = useMemo(() => games.filter((g) => g.playtimeForever > 0), [games]);
  const [left, setLeft] = useState<number | null>(null);

  const scan = useQuery({
    queryKey: ["achievements-progress", steamId, played.length],
    // Usar o `signal` faz a leitura parar quando a pessoa sai da tela; o que
    // já foi lido está guardado e a próxima visita continua dali.
    queryFn: async ({ signal }) => {
      let known = loadAchievementsProgress(steamId);
      const pending = gamesToRead(played, known, Date.now());
      let unread = 0;
      let error: string | null = null;
      for (let i = 0; i < pending.length; i += BATCH) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        setLeft(pending.length - i);
        const batch = pending.slice(i, i + BATCH);
        try {
          const res = await getAchievementsProgress({ steamId, appids: batch.map((g) => g.appid), apiKey });
          const minutes = new Map(batch.map((g) => [g.appid, g.playtimeForever]));
          known = { ...known };
          for (const g of res.games) {
            known[g.appid] = { unlocked: g.unlocked, total: g.total, playtime: minutes.get(g.appid) ?? 0, at: Date.now() };
          }
          saveAchievementsProgress(steamId, known);
          unread += batch.length - res.games.length;
          if (res.limited) error = "A Steam limitou as leituras por agora. Tenta de novo em alguns minutos.";
        } catch (e) {
          unread += batch.length;
          error = e instanceof Error ? e.message : "Não consegui falar com a Steam agora.";
        }
        if (error) {
          unread += Math.max(0, pending.length - i - batch.length);
          break;
        }
      }
      return { known, unread, error };
    },
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const appids = useMemo(() => (scan.data ? closestGames(played, scan.data.known) : []), [played, scan.data]);
  const details = useQuery({
    queryKey: ["achievements-hub", steamId, "quase", appids.join(",")],
    queryFn: () => getAchievementsHub({ steamId, appids, apiKey }),
    enabled: appids.length > 0,
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const ranked = useMemo(() => rankAlmostDone(details.data?.games ?? []), [details.data]);
  const byAppid = useMemo(() => new Map(games.map((g) => [g.appid, g])), [games]);
  const failure = scan.data?.error ?? (details.error instanceof Error ? details.error.message : null);

  return (
    <section aria-label="Conquistas quase prontas" className="py-3">
      <SectionTitle>Quase prontas</SectionTitle>
      <p className="-mt-1 mb-4 max-w-[70ch] text-sm text-[var(--dim)]">
        Os jogos mais fáceis de fechar em toda a sua biblioteca. Conta quantas conquistas faltam e quantos jogadores já têm
        cada uma; em jogos que muita gente compra e não joga, até as fáceis parecem raras.
      </p>
      {scan.isPending ? (
        <p role="status" className="py-3 text-sm text-[var(--dim)]">
          {left === null ? "Lendo sua biblioteca…" : `Lendo sua biblioteca: faltam ${left.toLocaleString("pt-BR")} jogos. Só demora na primeira vez.`}
        </p>
      ) : details.isLoading ? (
        <p role="status" className="py-3 text-sm text-[var(--dim)]">Buscando o que falta em cada jogo…</p>
      ) : ranked.length > 0 ? (
        <ul className="grid grid-cols-1 gap-x-10 gap-y-6 xl:grid-cols-2 3xl:grid-cols-3">
          {ranked.map((g) => <AlmostGameItem key={g.appid} item={g} game={byAppid.get(g.appid)} />)}
        </ul>
      ) : !failure && scan.data?.unread === 0 ? (
        <p className="py-3 text-sm text-[var(--dim)]">Nenhum jogo com metade das conquistas e até 10 faltando. Continua jogando e volta aqui.</p>
      ) : null}
      {!scan.isPending && (failure || (scan.data?.unread ?? 0) > 0) && (
        <div className="mt-4 text-sm text-[var(--dim)]">
          <p role="alert">
            {failure ?? "A Steam não liberou alguns jogos."}
            {scan.data && scan.data.unread > 0 && ` ${scan.data.unread === 1 ? "Ficou 1 jogo" : `Ficaram ${scan.data.unread.toLocaleString("pt-BR")} jogos`} sem ler.`}
          </p>
          <button
            type="button"
            disabled={scan.isFetching || details.isFetching}
            onClick={() => void (scan.data?.unread ? scan.refetch() : details.refetch())}
            className="paper mt-2 px-4 text-sm font-extrabold disabled:opacity-60"
          >
            {scan.isFetching || details.isFetching ? "Lendo…" : "Tentar de novo"}
          </button>
        </div>
      )}
    </section>
  );
}

function AlmostGameItem({ item, game }: { item: AlmostGame; game: DashboardGame | undefined }) {
  const [open, setOpen] = useState(false);
  const missing = open ? item.missing : item.missing.slice(0, SHOWN);
  const name = game?.name ?? item.name;
  const n = item.missing.length;
  return (
    <li>
      <div className="flex items-center gap-3">
        {game && <CapsuleThumb game={game} className="h-14 w-10" />}
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-bold leading-tight text-[var(--text)]">{name}</h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {n === 1 ? "falta 1" : `faltam ${n}`} de {item.total}
          </p>
        </div>
        <span className="shrink-0 rounded-lg bg-[var(--surface-2)] px-2 py-0.5 text-xs font-bold text-[var(--text)]">{difficulty(item.hardest)}</span>
      </div>
      <ul className="mt-3 space-y-2">
        {missing.map((a) => (
          <li key={a.apiname} className="flex items-start gap-3">
            <AchIcon achievement={a} size="h-9 w-9" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold leading-tight text-[var(--text)]">{a.displayName}</p>
              <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">{a.description || "Conquista secreta: a Steam não conta como se faz."}</p>
            </div>
            <span className="shrink-0 text-xs font-semibold text-[var(--dim)]">
              {a.globalPct === null ? "sem dado" : `${formatGlobalPct(a.globalPct)} têm`}
            </span>
          </li>
        ))}
      </ul>
      {n > SHOWN && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="link mt-1 min-h-9 text-sm">
          {open ? "Mostrar menos" : `Mostrar mais ${n - SHOWN}`}
          <span className="sr-only"> de {name}</span>
        </button>
      )}
    </li>
  );
}
