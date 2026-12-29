// Gráficos em SVG: uma série, um eixo, dica ao passar/tocar/usar setas e
// tabela equivalente para leitor de tela.

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

export interface ChartPoint {
  /** Texto do eixo e da dica: "12/11". */
  label: string;
  /** null = sem dado (não é zero). */
  value: number | null;
  /** Linha extra na dica: "14 partidas". */
  note?: string;
  /** Posição real no eixo, quando os pontos não têm o mesmo intervalo. */
  at?: number;
}

interface ChartProps {
  title: string;
  points: ChartPoint[];
  format: (value: number) => string;
  height?: number;
  /** Linha de referência com rótulo, ex.: 50%. */
  reference?: { value: number; label: string };
}

export function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** 3–5 marcas redondas cobrindo o intervalo. */
export function niceTicks(min: number, max: number): number[] {
  const span = max - min || Math.abs(max) || 1;
  const rough = span / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? rough;
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 0.999; t += step) ticks.push(Number(t.toFixed(10)));
  return ticks;
}

const RIGHT = 10;
const TOP = 10;
const BOTTOM = 22;

function Frame({
  title, points, format, height = 180, reference, ticks, tickLabel = format, children, band,
}: ChartProps & {
  ticks: number[];
  tickLabel?: (value: number) => string;
  /** true: cada ponto ocupa uma faixa (barras); false: pontos nas pontas. */
  band: boolean;
  children: (x: (i: number) => number, y: (v: number) => number, plot: { width: number; bottom: number }) => ReactNode;
}) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const LEFT = Math.max(40, ...ticks.map((t) => tickLabel(t).length * 6.5 + 10));
  const n = points.length;
  const low = ticks[0] ?? 0;
  const high = ticks[ticks.length - 1] ?? 1;
  const inner = Math.max(width - LEFT - RIGHT, 1);
  const bottom = height - BOTTOM;
  const first = points[0]?.at, last = points[n - 1]?.at;
  const x = (i: number) => {
    const at = points[i]?.at;
    if (at !== undefined && first !== undefined && last !== undefined && last > first) return LEFT + ((at - first) / (last - first)) * inner;
    return LEFT + (band ? ((i + 0.5) / n) * inner : n === 1 ? inner / 2 : (i / (n - 1)) * inner);
  };
  const y = (v: number) => bottom - ((v - low) / (high - low || 1)) * (bottom - TOP);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(inner / 64))));
  const point = active !== null ? points[active] : undefined;

  function track(e: PointerEvent<SVGSVGElement>) {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT;
    const i = band
      ? Math.floor((px / inner) * n)
      : points.reduce((best, _, j) => (Math.abs(x(j) - LEFT - px) < Math.abs(x(best) - LEFT - px) ? j : best), 0);
    setActive(Math.min(n - 1, Math.max(0, i)));
  }
  function onKey(e: KeyboardEvent) {
    const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!move) return;
    e.preventDefault();
    setActive((i) => Math.min(n - 1, Math.max(0, (i ?? (move > 0 ? -1 : n)) + move)));
  }

  return (
    <div ref={ref} className="relative min-w-0">
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${title}. Use as setas para ler cada ponto.`}
          tabIndex={0}
          onPointerMove={track}
          onPointerDown={track}
          onPointerLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={onKey}
          className="block touch-pan-y rounded-lg"
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} opacity={0.6} />
              <text x={LEFT - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--dim)">{tickLabel(t)}</text>
            </g>
          ))}
          {points.map((p, i) =>
            i % labelEvery === 0 ? (
              <text
                key={i} x={x(i)} y={height - 5} fontSize={11} fill="var(--dim)"
                textAnchor={!band && i === 0 ? "start" : !band && i === n - 1 ? "end" : "middle"}
              >
                {p.label}
              </text>
            ) : null,
          )}
          {reference && reference.value > low && reference.value < high && (
            <line
              x1={LEFT} x2={width - RIGHT} y1={y(reference.value)} y2={y(reference.value)}
              stroke="var(--sapphire)" strokeWidth={2} strokeDasharray="2 5" strokeLinecap="round"
            />
          )}
          {children(x, y, { width: inner, bottom })}
          {point && active !== null && (
            <g pointerEvents="none">
              <line x1={x(active)} x2={x(active)} y1={TOP} y2={bottom} stroke="var(--dim)" strokeWidth={1} opacity={0.5} />
              {!band && point.value !== null && (
                <circle cx={x(active)} cy={y(point.value)} r={5} fill="var(--you)" stroke="var(--surface)" strokeWidth={2} />
              )}
            </g>
          )}
        </svg>
      )}
      {width === 0 && <div style={{ height }} />}
      {point && active !== null && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] shadow-lg"
          style={x(active) > width / 2 ? { right: width - x(active) + 10 } : { left: x(active) + 10 }}
        >
          <p className="font-extrabold">{point.value === null ? "sem dado" : format(point.value)}</p>
          <p className="whitespace-nowrap text-[var(--dim)]">{point.label}{point.note ? ` · ${point.note}` : ""}</p>
        </div>
      )}
      <div className="sr-only"><table>
        <caption>{title}</caption>
        <tbody>
          {points.map((p, i) => (
            <tr key={i}>
              <th scope="row">{p.label}</th>
              <td>{p.value === null ? "sem dado" : format(p.value)}{p.note ? `, ${p.note}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

const numbers = (points: ChartPoint[]): number[] => points.flatMap((p) => (p.value === null ? [] : [p.value]));

export function LineChart({
  ticks, tickLabel, ...props
}: ChartProps & { ticks?: number[]; tickLabel?: (value: number) => string }) {
  const values = numbers(props.points);
  if (values.length < 2) {
    return <p className="py-6 text-center text-sm text-[var(--dim)]">Ainda não há pontos suficientes para desenhar uma linha.</p>;
  }
  const range = props.reference ? [...values, props.reference.value] : values;
  return (
    <Frame {...props} band={false} tickLabel={tickLabel} ticks={ticks ?? niceTicks(Math.min(...range), Math.max(...range))}>
      {(x, y) => {
        // Pontos sem dado interrompem a linha em vez de inventar um valor.
        let path = "";
        let pen = false;
        props.points.forEach((p, i) => {
          if (p.value !== null) path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
          pen = p.value !== null;
        });
        const alone = (i: number) => props.points[i - 1]?.value == null && props.points[i + 1]?.value == null;
        return (
          <>
            <path d={path} fill="none" stroke="var(--you)" strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
            {props.points.map((p, i) =>
              p.value !== null && alone(i) ? <circle key={i} cx={x(i)} cy={y(p.value)} r={4} fill="var(--you)" /> : null,
            )}
          </>
        );
      }}
    </Frame>
  );
}

/** Barras a partir do zero; valores negativos descem em vermelho. */
export function BarChart(props: ChartProps) {
  const values = numbers(props.points);
  if (values.length === 0) {
    return <p className="py-6 text-center text-sm text-[var(--dim)]">Ainda não há dados para este gráfico.</p>;
  }
  return (
    <Frame {...props} band ticks={niceTicks(Math.min(0, ...values), Math.max(0, ...values) || 1)}>
      {(x, y, plot) => {
        const w = Math.max(2, Math.min(28, plot.width / props.points.length - 2));
        return props.points.map((p, i) => {
          if (p.value === null) {
            return <line key={i} x1={x(i) - w / 2} x2={x(i) + w / 2} y1={y(0) - 1} y2={y(0) - 1} stroke="var(--dim)" strokeDasharray="2 2" />;
          }
          const h = Math.abs(y(p.value) - y(0));
          const r = Math.min(4, w / 2, h);
          const left = x(i) - w / 2;
          const dir = p.value < 0 ? 1 : -1;
          return (
            <path
              key={i}
              d={`M${left},${y(0)}v${dir * (h - r)}q0,${dir * r} ${r},${dir * r}h${w - 2 * r}q${r},0 ${r},${-dir * r}v${-dir * (h - r)}z`}
              fill={p.value < 0 ? "var(--red)" : "var(--you)"}
            />
          );
        });
      }}
    </Frame>
  );
}

/** Tendência pequena, dentro de tabela: o número ao lado é que informa. */
export function Sparkline({ values }: { values: (number | null)[] }) {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const low = Math.min(...known);
  const span = Math.max(...known) - low || 1;
  const pts = values.flatMap((v, i) =>
    v === null ? [] : [`${((i / (values.length - 1)) * 60 + 2).toFixed(1)},${(18 - ((v - low) / span) * 14).toFixed(1)}`],
  );
  return (
    <svg width={64} height={20} aria-hidden="true" className="inline-block align-middle">
      <polyline points={pts.join(" ")} fill="none" stroke="var(--you)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
