// Linha do tempo de uma partida.

import { Modal } from "../ui";
import { BarChart, LineChart } from "./charts";
import { Message, Portrait, count } from "./parts";
import { useMatchTimeline } from "./queries";

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function MatchTimeline({ steamId, matchId, onClose }: { steamId: string; matchId: number; onClose: () => void }) {
  const query = useMatchTimeline(steamId, matchId);
  const data = query.data;
  const title = data?.available ? `${data.won === null ? "Partida" : data.won ? "Vitória" : "Derrota"} em ${clock(data.durationS)}` : "Partida";
  const events = data?.available
    ? [
        ...data.kills.map((k) => ({ t: k.t, text: `Você abateu ${k.hero}`, tone: "var(--green)" })),
        ...data.deaths.map((d) => ({ t: d.t, text: `Morreu para ${d.hero}`, tone: "var(--red)" })),
        ...data.objectives.map((o) => ({ t: o.t, text: o.mine ? "Seu time destruiu um objetivo" : "Seu time perdeu um objetivo", tone: "var(--dim)" })),
      ].sort((a, b) => a.t - b.t)
    : [];
  return (
    <Modal title={title} onClose={onClose} size="wide">
      {query.isPending ? <Message>Abrindo a partida…</Message> : !data?.available ? <Message>{data?.error ?? "Não consegui abrir essa partida agora."}</Message> : (
        <div className="space-y-6 pt-4">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">Vantagem do seu time em almas</h3>
              <BarChart title="Vantagem do time em almas" points={data.points.map((p) => ({ label: clock(p.t), value: p.lead }))} format={(v) => `${v > 0 ? "+" : ""}${count(v)}`} />
            </div>
            <div className="min-w-0">
              <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">Suas almas</h3>
              <LineChart title="Suas almas" points={data.points.map((p) => ({ label: clock(p.t), value: p.souls }))} format={count} />
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">Compras</h3>
              <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {data.items.map((item, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm text-[var(--text)]">
                    <span className="w-11 shrink-0 text-xs text-[var(--dim)]">{clock(item.t)}</span>
                    <Portrait url={item.iconUrl} name={item.name} size="h-7 w-7" />
                    <span className="min-w-0 truncate">{item.name}{item.soldAt !== null && <span className="text-xs text-[var(--dim)]"> · vendido {clock(item.soldAt)}</span>}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">Acontecimentos</h3>
              <ul className="max-h-72 space-y-1 overflow-y-auto text-sm" tabIndex={0} aria-label="Acontecimentos da partida">
                {events.map((e, i) => (
                  <li key={i} className="flex items-center gap-2 text-[var(--text)]">
                    <span className="w-11 shrink-0 text-xs text-[var(--dim)]">{clock(e.t)}</span>
                    <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: e.tone }} />
                    {e.text}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {[true, false].map((mine) => (
              <div key={String(mine)}>
                <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">{mine ? "Seu time" : "Time inimigo"}</h3>
                <ul className="space-y-1">
                  {data.players.filter((p) => p.mine === mine).map((p, i) => (
                    <li key={i} className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm text-[var(--text)] ${p.me ? "bg-[var(--surface-2)] ring-1 ring-[var(--accent)]" : ""}`}>
                      <Portrait url={p.iconUrl} name={p.hero} size="h-7 w-7" />
                      <span className="min-w-0 flex-1 truncate font-bold">{p.hero}{p.me && " (você)"}</span>
                      <span>{p.k}/{p.d}/{p.a}</span>
                      <span className="w-16 text-right text-[var(--dim)]">{count(p.souls)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
