// Peças pequenas repetidas nas telas do Deadlock.

import type { ReactNode } from "react";
import { Link, setParams, slugify } from "../router";
import { useMetaFilter } from "./queries";

export const count = (value: number): string => Math.round(value).toLocaleString("pt-BR");
export const decimal = (value: number): string => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const pct = (value: number): string => `${(value * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
export const shortDate = (unix: number): string =>
  new Date(unix * 1000).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

export function Panel({ title, note, right, children }: { title: string; note?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-3xl bg-[var(--surface)] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-[var(--text)]">{title}</h2>
          {note && <p className="mt-0.5 text-xs leading-relaxed text-[var(--dim)]">{note}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Message({ children }: { children: ReactNode }) {
  return <p className="py-3 text-sm text-[var(--dim)]">{children}</p>;
}

export function Tile({ value, label, note }: { value: string; label: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-[var(--surface)] px-4 py-3">
      <p className="text-2xl font-bold text-[var(--text)]">{value}</p>
      <p className="text-sm font-bold text-[var(--text)]">{label}</p>
      {note && <p className="text-xs text-[var(--dim)]">{note}</p>}
    </div>
  );
}

export function Portrait({ url, name, size = "h-9 w-9" }: { url: string | null | undefined; name: string; size?: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={`${size} shrink-0 rounded-lg object-cover`} />
  ) : (
    <span aria-hidden="true" className={`${size} flex shrink-0 items-center justify-center rounded-lg bg-[var(--border)] font-bold text-[var(--dim)]`}>
      {name.slice(0, 1)}
    </span>
  );
}

export function Choice<T extends string>({
  label, value, options, onChange,
}: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
      >
        {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>
  );
}

const PERIODS = [["temporada", "Temporada atual"], ["30d", "Últimos 30 dias"], ["patch", "Desde o último patch"]] as const;
const TIERS = [["0", "Todos os ranks"], ["7", "Emissary ou mais"], ["9", "Phantom ou mais"], ["10", "Ascendant ou mais"], ["11", "Eternus"]] as const;

/** Recorte dos números do meta; vale para a tela toda e vai na URL. */
export function MetaFilterBar() {
  const filter = useMetaFilter();
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      <Choice label="Período" value={filter.period} options={PERIODS} onChange={(v) => setParams({ periodo: v === "temporada" ? null : v })} />
      <Choice label="Rank" value={String(filter.tier) as "0"} options={TIERS} onChange={(v) => setParams({ rank: v === "0" ? null : v })} />
    </div>
  );
}

export function Tabs({ label, items }: { label: string; items: { to: string; text: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto rounded-2xl bg-[var(--surface)] p-1">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          aria-current={item.active ? "page" : undefined}
          className={`flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-xl px-3 text-sm font-extrabold ${
            item.active ? "bg-[var(--surface-2)] text-[var(--accent)]" : "text-[var(--dim)] hover:text-[var(--text)]"
          }`}
        >
          {item.text}
        </Link>
      ))}
    </nav>
  );
}

/** Caminho do hub que mantém o recorte (período e rank) escolhido. */
export function deadlockPath(path: string, params: Record<string, string> = {}): string {
  const now = new URLSearchParams(location.search);
  const next = new URLSearchParams(params);
  for (const key of ["periodo", "rank"]) {
    const value = now.get(key);
    if (value) next.set(key, value);
  }
  const search = next.toString();
  return path + (search ? `?${search}` : "");
}

export const heroPath = (hero: { name: string }, section?: string): string =>
  deadlockPath(`/deadlock/herois/${slugify(hero.name)}`, section ? { ver: section } : {});
