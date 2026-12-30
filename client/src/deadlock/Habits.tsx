// Hábitos: em que momento a pessoa ganha mais.

import { useMemo } from "react";
import type { PlayerMatch } from "../../../shared/deadlock";
import { FEW_MATCHES, findings, habitGroups, type HabitRow } from "./habits";
import { Message, Panel, count, pct } from "./parts";
import { summarize } from "./playerStats";

const whole = (value: number): string => `${Math.round(value * 100)}%`;

export function Habits({ all, matches }: { all: PlayerMatch[]; matches: PlayerMatch[] }) {
  const groups = useMemo(() => habitGroups(all, matches), [all, matches]);
  const total = useMemo(() => summarize(matches), [matches]);
  const found = useMemo(() => findings(groups, total).slice(0, 3), [groups, total]);

  if (matches.length < FEW_MATCHES) {
    return (
      <Panel title="Poucas partidas nesse recorte">
        <Message>Precisa de pelo menos {FEW_MATCHES} partidas para falar de hábito. Escolhe um período maior ou outro modo.</Message>
      </Panel>
    );
  }
  return (
    <>
      <Panel title="O que pesa nos seus resultados">
        {found.length === 0 ? (
          <p className="max-w-[70ch] text-base leading-relaxed text-[var(--text)]">
            Nada se destaca: as diferenças abaixo podem ser só acaso. Um período maior ajuda a enxergar.
          </p>
        ) : (
          <ul className="space-y-2">
            {found.map(({ row, winRate, others, sure }) => (
              <li key={row.id} className="max-w-[70ch] text-lg leading-relaxed text-[var(--text)]">
                {sure ? "Você ganha" : "Parece que você ganha"} <strong className={winRate > others ? "text-[var(--green)]" : "text-[var(--red)]"}>{winRate > others ? "mais" : "menos"}</strong> {row.phrase}:{" "}
                <strong>{whole(winRate)}</strong>, contra {whole(others)} nas outras partidas.
                {!sure && <span className="block text-sm text-[var(--dim)]">É só um indício em {row.matches} partidas: ainda pode ser acaso.</span>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <p className="text-sm text-[var(--dim)]">
        O traço azul é a sua média no recorte: {pct(total.winRate)} em {count(total.matches)} partidas. Linhas apagadas têm menos de {FEW_MATCHES} partidas e variam muito.
      </p>
      <div className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-2">
        {groups.map((g) => (
          <Panel key={g.title} title={g.title} note={g.note}>
            <ul className="space-y-3">
              {g.rows.map((r) => <Row key={r.id} row={r} average={total.winRate} />)}
            </ul>
          </Panel>
        ))}
      </div>
    </>
  );
}

function Row({ row, average }: { row: HabitRow; average: number }) {
  const rate = row.matches > 0 ? row.wins / row.matches : null;
  const few = row.matches < FEW_MATCHES;
  return (
    <li>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className={few ? "text-[var(--dim)]" : "font-bold text-[var(--text)]"}>{row.label}</span>
        <span className="text-[var(--dim)]">
          {rate === null ? "nenhuma partida" : (
            <><strong className={few ? "" : "text-[var(--text)]"}>{whole(rate)}</strong> · {row.wins} de {count(row.matches)}</>
          )}
        </span>
      </div>
      <div aria-hidden="true" className="relative mt-1.5 h-2 bg-[var(--border)]">
        {rate !== null && <div className={`h-full bg-[var(--you)] ${few ? "opacity-40" : ""}`} style={{ width: `${rate * 100}%` }} />}
        <span className="absolute -top-1 h-4 w-1 -translate-x-1/2 bg-[var(--sapphire)]" style={{ left: `${average * 100}%` }} />
      </div>
    </li>
  );
}
