// Metas semanais: a pessoa escolhe o número, o app acompanha semana a semana.

import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Goal, GoalMetric, PlayerResponse } from "../../../shared/deadlock";
import type { HeroRosterHero } from "../api";
import { authGoals } from "../auth";
import {
  GOAL_METRICS, MIN_MATCHES, goalKey, goalStreak, goalTitle, goalWeeks, parseTarget, recentAverage, suggestTarget, targetText, type GoalWeek,
} from "./goals";
import { Choice, Message, Panel, Portrait, shortDate } from "./parts";
import { byHero } from "./playerStats";

const METRICS = (Object.keys(GOAL_METRICS) as GoalMetric[]).map((id) => [id, GOAL_METRICS[id].label] as const);
const MAX_GOALS = 8;
const games = (n: number): string => `${n} ${n === 1 ? "partida" : "partidas"}`;

export function Goals({ steamId, player, heroes }: { steamId: string; player: PlayerResponse; heroes: HeroRosterHero[] }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["goals", steamId], queryFn: () => authGoals(steamId), staleTime: 60_000 });
  const [now] = useState(() => Date.now() / 1000);
  const [state, setState] = useState({ busy: false, error: "" });
  const goals = query.data;

  async function save(next: Goal[]): Promise<boolean> {
    setState({ busy: true, error: "" });
    try {
      const saved = await authGoals(steamId, next);
      client.setQueryData(["goals", steamId], saved);
      setState({ busy: false, error: "" });
      return true;
    } catch (e) {
      setState({ busy: false, error: e instanceof Error ? e.message : "Não consegui salvar agora." });
      return false;
    }
  }

  if (query.isPending) return <Message>Buscando suas metas…</Message>;
  if (!goals) {
    return (
      <Panel title="Metas da semana">
        <Message>Não consegui buscar suas metas agora.</Message>
        <button type="button" onClick={() => void query.refetch()} className="paper px-4 text-sm font-extrabold">Tentar de novo</button>
      </Panel>
    );
  }
  return (
    <>
      <Panel title="Metas da semana" note={`A semana vai de segunda a domingo e conta a partir de ${MIN_MATCHES} partidas. Street Brawl fica de fora.`}>
        {goals.length === 0 ? <Message>Você ainda não tem metas. Cria a primeira aqui embaixo.</Message> : (
          <ul className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2 3xl:grid-cols-3">
            {goals.map((goal) => (
              <GoalCard
                key={goalKey(goal)}
                goal={goal}
                player={player}
                hero={heroes.find((h) => h.heroId === goal.heroId)}
                now={now}
                busy={state.busy}
                onRemove={() => void save(goals.filter((g) => goalKey(g) !== goalKey(goal)))}
              />
            ))}
          </ul>
        )}
      </Panel>
      <NewGoal goals={goals} player={player} heroes={heroes} now={now} busy={state.busy} onSave={save} />
      {state.error && <p role="alert" className="text-sm font-semibold text-[var(--red)]">{state.error}</p>}
    </>
  );
}

function GoalCard({ goal, player, hero, now, busy, onRemove }: {
  goal: Goal; player: PlayerResponse; hero: HeroRosterHero | undefined; now: number; busy: boolean; onRemove: () => void;
}) {
  const { format } = GOAL_METRICS[goal.metric];
  const weeks = useMemo(() => goalWeeks(player.matches, goal, now), [player.matches, goal, now]);
  const week = weeks[weeks.length - 1]!;
  // A semana atual ainda pode virar: só entra na conta se já está na meta.
  const open = (w: GoalWeek) => w === week && w.hit === false;
  const counted = weeks.filter((w) => w.hit !== null && !open(w));
  const streak = goalStreak(weeks);
  const missing = MIN_MATCHES - week.matches;
  const heroName = goal.heroId === null ? "Todos os heróis" : hero?.name ?? `Herói ${goal.heroId}`;
  return (
    <li className="min-w-0 rounded-xl bg-[var(--surface-2)] p-4">
      <div className="flex items-start gap-3">
        {goal.heroId !== null && <Portrait url={hero?.iconUrl} name={heroName} size="h-11 w-11" />}
        <div className="min-w-0 flex-1">
          <h3 className="font-extrabold text-[var(--text)]">{goalTitle(goal)}</h3>
          <p className="text-sm text-[var(--dim)]">{heroName}</p>
        </div>
        <button type="button" disabled={busy} onClick={onRemove} aria-label={`Remover meta: ${goalTitle(goal)}, ${heroName}`} className="min-h-9 shrink-0 text-sm link disabled:opacity-60">
          Remover
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-3">
        <span className="wide text-3xl font-extrabold text-[var(--text)]">{week.value === null ? "—" : format(week.value)}</span>
        <span className="text-sm text-[var(--dim)]">nesta semana, em {games(week.matches)}</span>
      </div>
      <p className={`mt-1 text-sm font-bold ${week.hit ? "text-[var(--accent)]" : "text-[var(--text)]"}`}>
        {week.hit === null ? `${missing === 1 ? "Falta" : "Faltam"} ${games(missing)} para a semana contar` : week.hit ? "✓ Dentro da meta" : "Ainda fora da meta"}
      </p>
      <ol className="mt-4 grid grid-cols-8 gap-1" aria-label="Últimas 8 semanas">
        {weeks.map((w) => {
          const status = w.hit === null ? "não contou" : open(w) ? "em andamento" : w.hit ? "cumprida" : "não cumprida";
          const detail = `Semana de ${shortDate(w.start)}: ${w.value === null ? "sem partidas" : `${format(w.value)} em ${games(w.matches)}, ${status}`}`;
          return (
            <li key={w.start} title={detail} className="min-w-0 text-center">
              <span
                aria-hidden="true"
                className={`flex h-8 items-center justify-center rounded-lg text-sm font-extrabold ${
                  w.hit ? "bg-[var(--accent)] text-[var(--on-status)]" : w.hit === false && !open(w) ? "bg-[var(--border)] text-[var(--text)]" : "border border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                {w.hit ? "✓" : open(w) ? "…" : w.hit === false ? "✕" : "–"}
              </span>
              <span aria-hidden="true" className="mt-1 block text-[11px] text-[var(--dim)]">{shortDate(w.start)}</span>
              <span className="sr-only">{detail}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-sm text-[var(--dim)]">
        {counted.length === 0
          ? `Nenhuma semana completa com ${MIN_MATCHES} partidas ainda.`
          : `Cumprida em ${counted.filter((w) => w.hit).length} de ${counted.length} ${counted.length === 1 ? "semana" : "semanas"}${streak >= 2 ? ` · ${streak} seguidas` : ""}`}
      </p>
    </li>
  );
}

function NewGoal({ goals, player, heroes, now, busy, onSave }: {
  goals: Goal[]; player: PlayerResponse; heroes: HeroRosterHero[]; now: number; busy: boolean; onSave: (next: Goal[]) => Promise<boolean>;
}) {
  const [metric, setMetric] = useState<GoalMetric>(() => METRICS.find(([id]) => !goals.some((g) => g.metric === id && g.heroId === null))?.[0] ?? "deaths");
  const [hero, setHero] = useState("todos");
  // null = a pessoa ainda não mexeu: mostra a sugestão.
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState("");
  const heroOptions = useMemo(() => {
    const names = new Map(heroes.map((h) => [h.heroId, h.name]));
    const played = byHero(player.matches.filter((m) => m.mode !== "brawl")).flatMap(({ heroId }) => {
      const name = names.get(heroId);
      return name ? [[String(heroId), name] as const] : [];
    });
    return [["todos", "Todos os heróis"] as const, ...played];
  }, [heroes, player.matches]);

  const heroId = hero === "todos" ? null : Number(hero);
  const { format } = GOAL_METRICS[metric];
  const average = recentAverage(player.matches, metric, heroId, now);
  const text = typed ?? (average === null ? "" : targetText(metric, suggestTarget(metric, average)));
  const existing = goals.find((g) => goalKey(g) === goalKey({ metric, heroId }));
  const full = !existing && goals.length >= MAX_GOALS;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const target = parseTarget(metric, text);
    if (target === null) {
      setError(metric === "winRate" ? "Digita uma porcentagem de 1 a 100." : "Digita um número válido, como 5 ou 5,5.");
      return;
    }
    setError("");
    const goal = { metric, target, heroId };
    const next = existing ? goals.map((g) => (g === existing ? goal : g)) : [...goals, goal];
    if (await onSave(next)) setTyped(null);
  }

  return (
    <Panel title="Criar ou mudar meta">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Choice label="Meta" value={metric} options={METRICS} onChange={(v) => { setMetric(v); setTyped(null); setError(""); }} />
          <Choice label="Herói" value={hero} options={heroOptions} onChange={(v) => { setHero(v); setTyped(null); setError(""); }} />
          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
            {GOAL_METRICS[metric].lessIsBetter ? "No máximo" : "Pelo menos"}
            <input
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(e) => setTyped(e.target.value)}
              aria-invalid={error !== ""}
              aria-describedby="goal-hint"
              className="field w-24 rounded-xl px-3 py-1.5 text-sm font-semibold text-[var(--text)]"
            />
            {metric === "winRate" && "%"}
          </label>
          <button type="submit" disabled={busy || full} className="paper px-5 text-sm font-extrabold disabled:opacity-60">
            {existing ? "Salvar mudança" : "Criar meta"}
          </button>
        </div>
        <p id="goal-hint" className="text-sm text-[var(--dim)]">
          {full
            ? `O limite é de ${MAX_GOALS} metas. Remove uma para criar outra.`
            : average === null
              ? "Poucas partidas nas últimas 4 semanas para sugerir um número."
              : `Sua média nas últimas 4 semanas é ${format(average)}.${typed === null ? " O número é uma sugestão um pouco melhor que ela." : ""}`}
          {existing && ` Você já tem essa meta: ${goalTitle(existing).toLowerCase()}.`}
        </p>
        {error && <p role="alert" className="text-sm font-semibold text-[var(--red)]">{error}</p>}
      </form>
    </Panel>
  );
}
