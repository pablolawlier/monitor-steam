import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueries, type Query } from "@tanstack/react-query";
import {
  ApiError,
  getDashboard,
  getDeadlockStats,
  loadCachedDeadlockStats,
  saveCachedDeadlockStats,
  type Dashboard,
  type DeadlockStats,
} from "./api";
import type { SteamUser } from "./App";
import { formatHours, formatHoursLong, formatKda, formatPct } from "./format";
import { Icon, ICONS } from "./ui";

// ---------------------------------------------------------------------------
// Compare profiles — 2 to 4 saved Steam users side by side.
// Steam data comes from the same getDashboard() the monitor uses (and
// shares its react-query cache, so no profile is fetched twice); Deadlock
// data comes from the same community-API stats (no Steam key needed).
// Per-row best values are highlighted; a row only crowns a winner when
// at least 2 profiles have a comparable value for it.
// ---------------------------------------------------------------------------

const MAX_COMPARE = 4;
const MIN_COMPARE = 2;

type SteamCell =
  | { kind: "loading" }
  | { kind: "no-key"; invalid: boolean }
  | { kind: "private" }
  | { kind: "error"; message: string }
  | {
      kind: "ok";
      profile: NonNullable<Dashboard["profile"]>;
      totalMinutes: number;
      gameCount: number;
      playedCount: number;
      minutes2weeks: number;
      recentCount: number;
      topGame: { name: string; minutes: number } | null;
      level: number | null;
    };

type DeadlockCell =
  | { kind: "loading" }
  | { kind: "empty"; message: string }
  | { kind: "ok"; stats: DeadlockStats };

function steamCellFor(query: {
  data?: Dashboard;
  error?: unknown;
  isPending: boolean;
}): SteamCell {
  if (query.isPending && !query.data) return { kind: "loading" };
  const err = query.error;
  if (err instanceof ApiError) {
    if (err.code === "missing_api_key") return { kind: "no-key", invalid: false };
    if (err.code === "invalid_api_key") return { kind: "no-key", invalid: true };
    return { kind: "error", message: err.message };
  }
  if (err instanceof Error) return { kind: "error", message: err.message };
  const d = query.data;
  if (!d) return { kind: "error", message: "Não consegui carregar este perfil." };
  if (d.isPrivate || !d.profile) return { kind: "private" };
  const games = d.games;
  const totalMinutes = games.reduce((sum, g) => sum + g.playtimeForever, 0);
  const minutes2weeks = games.reduce((sum, g) => sum + g.playtime2weeks, 0);
  let topGame: { name: string; minutes: number } | null = null;
  for (const g of games) {
    if (!topGame || g.playtimeForever > topGame.minutes) {
      topGame = { name: g.name, minutes: g.playtimeForever };
    }
  }
  return {
    kind: "ok",
    profile: d.profile,
    totalMinutes,
    gameCount: games.length,
    playedCount: games.filter((g) => g.playtimeForever > 0).length,
    minutes2weeks,
    recentCount: games.filter((g) => g.playtime2weeks > 0).length,
    topGame,
    level: d.profile.level ?? null,
  };
}

function deadlockCellFor(query: {
  data?: DeadlockStats;
  error?: unknown;
  isPending: boolean;
}): DeadlockCell {
  if (query.isPending && !query.data) return { kind: "loading" };
  const s = query.data;
  if (s?.available && s.matches > 0) return { kind: "ok", stats: s };
  if (s?.error) return { kind: "empty", message: s.error };
  if (query.error instanceof Error) return { kind: "empty", message: query.error.message };
  return { kind: "empty", message: "Sem partidas registradas na API comunitária." };
}

/** True for the cells holding the best value — only when at least 2 profiles have one. */
function winners(values: (number | null)[]): boolean[] {
  const present = values.filter((v): v is number => v !== null);
  if (present.length < MIN_COMPARE) return values.map(() => false);
  const max = Math.max(...present);
  return values.map((v) => v !== null && v === max);
}

const BEST_BADGE = (
  <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#241a02]">
    <Icon path={ICONS.trophy} className="h-3.5 w-3.5" />
    melhor
  </span>
);

function ValueCell({ children, best }: { children: ReactNode; best?: boolean }) {
  return (
    <div className={best ? "rounded-xl bg-[var(--accent)]/10 px-2 py-1.5 -mx-2" : ""}>
      {children}
      {best ? <span className="block">{BEST_BADGE}</span> : null}
    </div>
  );
}

function MainValue({ children }: { children: ReactNode }) {
  return <p className="font-mono text-xl font-bold leading-tight text-[var(--text)]">{children}</p>;
}

function SubValue({ children }: { children: ReactNode }) {
  return <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">{children}</p>;
}

function InfoCell({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-snug text-[var(--dim)]">{children}</p>;
}

function CompareRow({
  label,
  values,
  cells,
}: {
  label: string;
  /** Comparable number per column (null = no value); drives the "melhor" badge. */
  values: (number | null)[];
  cells: ReactNode[];
}) {
  const win = winners(values);
  return (
    <tr className="border-t border-[var(--border)]">
      <th
        scope="row"
        className="w-28 px-3 py-3 text-left align-top text-sm font-bold text-[var(--text)]"
      >
        {label}
      </th>
      {cells.map((cell, i) => (
        <td key={i} className="min-w-36 px-3 py-3 align-top">
          <ValueCell best={win[i]}>{cell}</ValueCell>
        </td>
      ))}
    </tr>
  );
}

function SectionHeader({ label, span }: { label: string; span: number }) {
  return (
    <tr>
      <td
        colSpan={span}
        className="bg-[var(--surface-2)] px-3 py-2.5 text-sm font-extrabold text-[var(--text)]"
      >
        {label}
      </td>
    </tr>
  );
}

function FormSequence({ results }: { results: boolean[] }) {
  return (
    <span className="mt-1.5 flex flex-wrap gap-1" aria-hidden="true">
      {results.map((won, i) => (
        <span
          key={i}
          className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${
            won ? "bg-[#a4d007] text-[#14240a]" : "bg-[#e5484d] text-white"
          }`}
        >
          {won ? "V" : "D"}
        </span>
      ))}
    </span>
  );
}

export function CompareView({
  users,
  onOpenProfiles,
  onClose,
  setNotice,
}: {
  users: SteamUser[];
  onOpenProfiles: () => void;
  onClose: () => void;
  setNotice: (text: string) => void;
}) {
  // Pabim + the next saved profile, when there is one.
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const pabim =
      users.find((u) => u.steamId === "76561199009613828") ?? users[0];
    const others = users.filter((u) => u.id !== pabim?.id);
    return [pabim, others[0]]
      .filter((u): u is SteamUser => Boolean(u))
      .map((u) => u.id);
  });

  // A removed profile leaves the selection on its own.
  useEffect(() => {
    setSelectedIds((prev) => {
      const pruned = prev.filter((id) => users.some((u) => u.id === id));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [users]);

  const selectedUsers = selectedIds
    .map((id) => users.find((u) => u.id === id))
    .filter((u): u is SteamUser => Boolean(u));

  const steamQueries = useQueries({
    queries: selectedUsers.map((u) => ({
      queryKey: ["dashboard", u.steamId],
      queryFn: (): Promise<Dashboard> =>
        getDashboard({ steamId: u.steamId, apiKey: u.apiKey }),
      retry: false,
      refetchInterval: (query: Query<Dashboard, Error>) =>
        query.state.data ? 60 * 1000 : false,
      refetchOnWindowFocus: false,
    })),
  });

  const deadlockQueries = useQueries({
    queries: selectedUsers.map((u) => ({
      queryKey: ["deadlock-stats", u.steamId],
      queryFn: (): Promise<DeadlockStats> => getDeadlockStats({ steamId: u.steamId }),
      staleTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      initialData: () => loadCachedDeadlockStats(u.steamId)?.stats,
      initialDataUpdatedAt: () => loadCachedDeadlockStats(u.steamId)?.savedAt ?? 0,
    })),
  });

  // Keep the Deadlock cache fresh for the next load (same as the
  // Deadlock section does); the ref guard avoids rewriting on every render.
  const savedDeadlockRef = useRef<Record<string, number>>({});
  useEffect(() => {
    selectedUsers.forEach((u, i) => {
      const q = deadlockQueries[i];
      const d = q?.data;
      if (!d?.available) return;
      const stamp = q?.dataUpdatedAt ?? 0;
      if (savedDeadlockRef.current[u.steamId] === stamp) return;
      savedDeadlockRef.current[u.steamId] = stamp;
      saveCachedDeadlockStats(u.steamId, d);
    });
  });

  function toggleUser(id: string) {
    if (selectedIds.includes(id)) {
      if (selectedIds.length <= MIN_COMPARE) {
        setNotice(`Escolhe pelo menos ${MIN_COMPARE} perfis pra comparar.`);
        return;
      }
      setSelectedIds(selectedIds.filter((x) => x !== id));
      return;
    }
    if (selectedIds.length >= MAX_COMPARE) {
      setNotice(`Dá pra comparar até ${MAX_COMPARE} perfis por vez.`);
      return;
    }
    setSelectedIds([...selectedIds, id]);
  }

  const steamCells = steamQueries.map((q) => steamCellFor(q));
  const deadlockCells = deadlockQueries.map((q) => deadlockCellFor(q));

  const steamValue = (cell: SteamCell, pick: (ok: Extract<SteamCell, { kind: "ok" }>) => number | null): number | null =>
    cell.kind === "ok" ? pick(cell) : null;

  return (
    <div className="mt-4 space-y-5">
      <div>
        <button
          type="button"
          onClick={onClose}
          className="text-sm font-extrabold text-[var(--accent)]"
        >
          ‹ Voltar ao monitor
        </button>
        <h1 className="mt-2 text-2xl font-black leading-tight text-[var(--text)]">
          Comparar perfis
        </h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Perfis salvos lado a lado — Steam e Deadlock. O melhor valor de cada linha ganha o
          selo &ldquo;melhor&rdquo;.
        </p>
      </div>

      <section
        aria-label="Escolher perfis"
        className="rounded-3xl bg-[var(--surface)] p-5"
      >
        <h2 className="text-sm font-extrabold text-[var(--text)]">
          Escolhe de {MIN_COMPARE} a {MAX_COMPARE} perfis
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {users.map((u) => {
            const active = selectedIds.includes(u.id);
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => toggleUser(u.id)}
                aria-pressed={active}
                className={`rounded-full px-4 py-2.5 text-sm font-extrabold ${
                  active
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "bg-[var(--surface-2)] text-[var(--text)]"
                }`}
              >
                {u.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onOpenProfiles}
            className="rounded-full bg-[var(--surface-2)] px-4 py-2.5 text-sm font-bold text-[var(--text)]"
          >
            + Adicionar perfil
          </button>
        </div>
        {users.length < MIN_COMPARE && (
          <p className="mt-3 text-sm text-[var(--dim)]">
            Só há um perfil salvo — adiciona pelo menos mais um pra comparar.
          </p>
        )}
      </section>

      {selectedUsers.length < MIN_COMPARE ? (
        <p className="rounded-3xl bg-[var(--surface)] px-5 py-8 text-center text-sm text-[var(--dim)]">
          Escolhe pelo menos {MIN_COMPARE} perfis acima pra ver a comparação.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-3xl bg-[var(--surface)]">
          <table className="w-full min-w-[560px] border-collapse">
            <thead>
              <tr>
                <th className="w-28 px-3 py-4 text-left align-top text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                  Comparar
                </th>
                {selectedUsers.map((u, i) => {
                  const cell = steamCells[i];
                  const avatarUrl = cell?.kind === "ok" ? cell.profile.avatarUrl : null;
                  const name = cell?.kind === "ok" ? cell.profile.personaName : u.name;
                  return (
                    <th key={u.id} className="min-w-36 px-3 py-4 text-left align-top">
                      <span className="flex items-center gap-2.5">
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt={`Avatar de ${name}`}
                            className="h-11 w-11 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-2)] font-mono text-xl font-bold text-[var(--dim)]">
                            {name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate font-extrabold text-[var(--text)]">
                            {name}
                          </span>
                          <span className="block truncate font-mono text-[11px] text-[var(--dim)]">
                            {u.steamId}
                          </span>
                        </span>
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              <SectionHeader label="Steam" span={1 + selectedUsers.length} />
              <CompareRow
                label="Horas totais"
                values={steamCells.map((c) => steamValue(c, (ok) => ok.totalMinutes))}
                cells={steamCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      <MainValue>{formatHours(cell.totalMinutes)}</MainValue>
                      <SubValue>{formatHoursLong(cell.totalMinutes)}</SubValue>
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Carregando…</InfoCell>
                  ) : cell.kind === "no-key" ? (
                    <InfoCell key={i}>
                      {cell.invalid
                        ? "Chave deste perfil inválida — conecta outra chave pra ver os dados da Steam."
                        : "Conecte a chave deste perfil pra ver os dados da Steam."}
                    </InfoCell>
                  ) : cell.kind === "private" ? (
                    <InfoCell key={i}>Perfil ou biblioteca não públicos.</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="Jogos na biblioteca"
                values={steamCells.map((c) => steamValue(c, (ok) => ok.gameCount))}
                cells={steamCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      <MainValue>{cell.gameCount}</MainValue>
                      <SubValue>{cell.playedCount} já jogados</SubValue>
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Carregando…</InfoCell>
                  ) : cell.kind === "no-key" ? (
                    <InfoCell key={i}>Conecte a chave deste perfil.</InfoCell>
                  ) : cell.kind === "private" ? (
                    <InfoCell key={i}>Biblioteca não pública.</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="Últimas 2 semanas"
                values={steamCells.map((c) => steamValue(c, (ok) => ok.minutes2weeks))}
                cells={steamCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      <MainValue>{formatHours(cell.minutes2weeks)}</MainValue>
                      <SubValue>
                        {cell.recentCount} {cell.recentCount === 1 ? "jogo" : "jogos"} no período
                      </SubValue>
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Carregando…</InfoCell>
                  ) : cell.kind === "no-key" ? (
                    <InfoCell key={i}>Conecte a chave deste perfil.</InfoCell>
                  ) : cell.kind === "private" ? (
                    <InfoCell key={i}>Biblioteca não pública.</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="Jogo mais jogado"
                values={steamCells.map((c) =>
                  steamValue(c, (ok) => ok.topGame?.minutes ?? null),
                )}
                cells={steamCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    cell.topGame ? (
                      <span key={i}>
                        <span className="block truncate font-bold leading-tight text-[var(--text)]">
                          {cell.topGame.name}
                        </span>
                        <SubValue>{formatHours(cell.topGame.minutes)} no total</SubValue>
                      </span>
                    ) : (
                      <InfoCell key={i}>Nenhum jogo registrado.</InfoCell>
                    )
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Carregando…</InfoCell>
                  ) : cell.kind === "no-key" ? (
                    <InfoCell key={i}>Conecte a chave deste perfil.</InfoCell>
                  ) : cell.kind === "private" ? (
                    <InfoCell key={i}>Biblioteca não pública.</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="Nível Steam"
                values={steamCells.map((c) => steamValue(c, (ok) => ok.level))}
                cells={steamCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      <MainValue>{cell.level ?? "—"}</MainValue>
                      {cell.level === null && <SubValue>Steam não informou</SubValue>}
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Carregando…</InfoCell>
                  ) : cell.kind === "no-key" ? (
                    <InfoCell key={i}>Conecte a chave deste perfil.</InfoCell>
                  ) : cell.kind === "private" ? (
                    <InfoCell key={i}>Perfil não público.</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />

              <SectionHeader label="Deadlock" span={1 + selectedUsers.length} />
              <CompareRow
                label="Partidas"
                values={deadlockCells.map((c) => (c.kind === "ok" ? c.stats.matches : null))}
                cells={deadlockCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      <MainValue>{cell.stats.matches}</MainValue>
                      <SubValue>{cell.stats.wins} vitórias</SubValue>
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Buscando stats do Deadlock…</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="Win rate"
                values={deadlockCells.map((c) => (c.kind === "ok" ? c.stats.winRate : null))}
                cells={deadlockCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      {/* Percentual em fonte proporcional (Archivo): em mono, a
                          vírgula decimal rende "49, 5%" com espaço largo. */}
                      <MainValue>
                        <span className="font-sans">{formatPct(cell.stats.winRate)}</span>
                      </MainValue>
                      <SubValue>
                        {cell.stats.wins}V – {cell.stats.matches - cell.stats.wins}D
                      </SubValue>
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Buscando stats do Deadlock…</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="KDA"
                values={deadlockCells.map((c) => (c.kind === "ok" ? c.stats.kda : null))}
                cells={deadlockCells.map((cell, i) =>
                  cell.kind === "ok" ? (
                    <span key={i}>
                      <MainValue>{formatKda(cell.stats.kda)}</MainValue>
                      <SubValue>
                        {cell.stats.kills}/{cell.stats.deaths}/{cell.stats.assists}
                      </SubValue>
                    </span>
                  ) : cell.kind === "loading" ? (
                    <InfoCell key={i}>Buscando stats do Deadlock…</InfoCell>
                  ) : (
                    <InfoCell key={i}>{cell.message}</InfoCell>
                  ),
                )}
              />
              <CompareRow
                label="Herói mais jogado"
                values={deadlockCells.map((c) =>
                  c.kind === "ok" ? (c.stats.heroes[0]?.matches ?? null) : null,
                )}
                cells={deadlockCells.map((cell, i) => {
                  if (cell.kind !== "ok") {
                    return cell.kind === "loading" ? (
                      <InfoCell key={i}>Buscando stats do Deadlock…</InfoCell>
                    ) : (
                      <InfoCell key={i}>{cell.message}</InfoCell>
                    );
                  }
                  const hero = cell.stats.heroes[0];
                  return hero ? (
                    <span key={i}>
                      <span className="block truncate font-bold leading-tight text-[var(--text)]">
                        {hero.name}
                      </span>
                      <SubValue>
                        {hero.matches} partidas · {formatPct(hero.winRate)} de vitórias · KDA{" "}
                        {formatKda(hero.kda)}
                      </SubValue>
                    </span>
                  ) : (
                    <InfoCell key={i}>Sem heróis registrados.</InfoCell>
                  );
                })}
              />
              <CompareRow
                label="Forma recente"
                values={deadlockCells.map((c) =>
                  c.kind === "ok" && c.stats.recentForm
                    ? c.stats.recentForm.wins / c.stats.recentForm.matches
                    : null,
                )}
                cells={deadlockCells.map((cell, i) => {
                  if (cell.kind !== "ok") {
                    return cell.kind === "loading" ? (
                      <InfoCell key={i}>Buscando stats do Deadlock…</InfoCell>
                    ) : (
                      <InfoCell key={i}>{cell.message}</InfoCell>
                    );
                  }
                  const form = cell.stats.recentForm;
                  if (!form) return <InfoCell key={i}>Sem forma recente registrada.</InfoCell>;
                  return (
                    <span key={i}>
                      <MainValue>
                        {/* Percentual em fonte proporcional (Archivo): em mono, a
                            vírgula decimal rende "49, 5%" com espaço largo. */}
                        <span className="font-sans">
                          {formatPct(form.wins / form.matches)}
                        </span>
                        <span className="ml-2 text-sm font-bold text-[var(--dim)]">
                          {form.wins}V – {form.matches - form.wins}D
                        </span>
                      </MainValue>
                      <FormSequence results={form.results} />
                    </span>
                  );
                })}
              />
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs leading-relaxed text-[var(--dim)]">
        Os dados da Steam vêm da API oficial e precisam da chave de cada perfil (ou da chave
        do servidor); sem ela, a coluna mostra como conectar. Os stats do Deadlock vêm da API
        comunitária (deadlock-api.com) e não precisam de chave — cobrem só as partidas
        registradas por lá.
      </p>
    </div>
  );
}
