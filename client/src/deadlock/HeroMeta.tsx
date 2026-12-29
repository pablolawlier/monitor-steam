// Builds, itens e ordem de habilidades de um herói.

import { useEffect, useMemo, useState } from "react";
import { BuildDetailPanel, formatBuyTime, slotLabel } from "../DeadlockViews";
import { formatPct, type DeadlockStats } from "../format";
import { Link, slugify } from "../router";
import { count as formatCount, deadlockPath } from "./parts";
import { useHeroMaxFirst, useHeroMeta } from "./queries";

const points = (value: number): string =>
  value.toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

type ItemSort = "impacto" | "escolha" | "winrate";

export function MetaSection({
  hero,
  own = null,
}: {
  hero: { heroId: number; name: string };
  /** The player's own item counts with this hero, when known. */
  own?: DeadlockStats["heroItems"][number] | null;
}) {
  const metaQuery = useHeroMeta(hero.heroId);
  const maxFirstQuery = useHeroMaxFirst(hero.heroId);
  const [itemSort, setItemSort] = useState<ItemSort>("escolha");
  const [openBuildId, setOpenBuildId] = useState<number | null>(null);
  const meta = metaQuery.data;
  const maxFirst = maxFirstQuery.data;
  useEffect(() => {
    setOpenBuildId(null);
  }, [hero.heroId]);

  const sortedItems = useMemo(() => {
    if (!meta) return [];
    const list = [...meta.items];
    if (itemSort === "winrate") list.sort((a, b) => b.winRate - a.winRate);
    else if (itemSort === "impacto") list.sort((a, b) => (b.impact?.value ?? -99) - (a.impact?.value ?? -99));
    else list.sort((a, b) => b.pickRate - a.pickRate);
    return list;
  }, [meta, itemSort]);

  const windowDate = meta?.windowStart
    ? new Date(meta.windowStart).toLocaleDateString("pt-BR")
    : null;

  return (
    <div>
      <h4 className="mb-1 subheading text-[var(--text)]">
        Builds e itens do meta — {hero.name}
      </h4>
      <p className="mb-2 text-xs text-[var(--dim)]">
        O que o pessoal mais usa com {hero.name} agora: as builds mais jogadas, os itens
        mais escolhidos com a porcentagem de escolha e a ordem de habilidades mais comum.
      </p>
      {metaQuery.isPending && !meta ? (
        <p className="text-sm text-[var(--dim)]">Buscando builds e itens do meta…</p>
      ) : !meta?.available ? (
        <p className="text-sm text-[var(--dim)]">
          {meta?.error ?? "Não consegui buscar os dados do meta desse herói agora."}
        </p>
      ) : (
        <>
          {meta.builds.length > 0 && (
            <div>
              <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
                Builds mais jogadas
              </h5>
              <p className="mb-2 text-xs text-[var(--dim)]">
                Toca numa build pra ver o ID e os itens dela, ou{" "}
                <Link to={deadlockPath("/deadlock/builds", { heroi: slugify(hero.name) })} className="link">abre a tela de builds</Link>.
              </p>
              <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2 3xl:grid-cols-3">
                {meta.builds.map((build, i) => {
                  const open = openBuildId === build.buildId;
                  return (
                    <li key={build.buildId} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setOpenBuildId(open ? null : build.buildId)}
                        aria-expanded={open}
                        aria-label={`${open ? "Fechar" : "Ver itens da build"} ${build.name}, ID ${build.buildId}`}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                          open
                            ? "bg-[var(--surface-2)] ring-2 ring-[var(--accent)]"
                            : "bg-[var(--surface-2)] hover:bg-[var(--surface)]"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="shrink-0 text-xs font-bold text-[var(--dim)]"
                        >
                          #{i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-sm font-bold text-[var(--text)]"
                            title={build.name}
                          >
                            {build.name}
                          </span>
                          <span className="block text-xs text-[var(--dim)]">
                            {formatCount(build.players)} jogadores · {formatCount(build.matches)}{" "}
                            partidas
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-base font-bold text-[var(--text)]">
                            {formatPct(build.winRate)}
                          </span>
                          <span className="block text-[11px] font-semibold text-[var(--dim)]">
                            vitórias
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className="shrink-0 text-sm font-bold text-[var(--dim)]"
                        >
                          {open ? "▾" : "▸"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {openBuildId !== null && (
                <BuildDetailPanel
                  heroId={hero.heroId}
                  buildId={openBuildId}
                  onClose={() => setOpenBuildId(null)}
                />
              )}
            </div>
          )}

          {meta.items.length > 0 && (
            <div className="mt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-sm font-extrabold text-[var(--text)]">
                  Itens mais escolhidos{" "}
                  <span className="font-semibold text-[var(--dim)]">
                    ({formatCount(meta.heroMatchesTotal)} partidas com {hero.name})
                  </span>
                </h5>
                <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
                  Ordenar
                  <select
                    value={itemSort}
                    onChange={(e) => setItemSort(e.target.value as ItemSort)}
                    aria-label="Ordenar itens do meta"
                    className="field rounded-xl px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
                  >
                    <option value="escolha">Mais escolhidos</option>
                    {meta.items.some((i) => i.impact) && <option value="impacto">Maior impacto</option>}
                    <option value="winrate">Maior taxa de vitória</option>
                  </select>
                </label>
              </div>
              <ul className="grid grid-cols-1 gap-1.5 xl:grid-cols-2 3xl:grid-cols-3">
                {sortedItems.map((item, i) => {
                  const buyTime = formatBuyTime(item.avgBuyTimeS);
                  return (
                    <li
                      key={item.itemId}
                      className="rounded-xl bg-[var(--surface-2)] px-3 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt={`Ícone de ${item.name}`}
                            className="h-10 w-10 shrink-0 rounded-lg object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-bold text-[var(--dim)]">
                            {item.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-[var(--text)]">
                            <span className="mr-1.5 text-xs text-[var(--dim)]">
                              #{i + 1}
                            </span>
                            {item.name}
                          </span>
                          <span className="block text-xs text-[var(--dim)]">
                            {slotLabel(item.slotType)}
                            {item.tier ? ` · tier ${item.tier}` : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-base font-bold text-[var(--text)]">
                            {formatPct(item.pickRate)}
                          </span>
                          <span className="block text-[11px] font-semibold text-[var(--dim)]">
                            escolha
                          </span>
                        </span>
                      </div>
                      <div
                        aria-hidden="true"
                        className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
                      >
                        <div
                          className="h-full bg-[var(--sapphire)]"
                          style={{ width: `${Math.min(item.pickRate * 100, 100)}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-[var(--dim)]">
                        {formatPct(item.winRate)} de vitórias quando comprado
                        {buyTime ? ` · compra média ${buyTime}` : ""}
                        {item.sellRate !== null && item.sellRate !== undefined
                          ? ` · vendido em ${formatPct(item.sellRate)} das compras`
                          : ""}
                        {own && own.matches > 0
                          ? ` · você compra em ${formatPct((own.items.find((x) => x.itemId === item.itemId)?.matches ?? 0) / own.matches)}`
                          : ""}
                      </p>
                      {item.impact && (
                        <p className="mt-0.5 text-xs font-semibold text-[var(--text)]">
                          Impacto {points(item.impact.value)} p.p. na chance de vitória{" "}
                          <span className="text-[var(--dim)]">
                            (entre {points(item.impact.low)} e {points(item.impact.high)})
                          </span>
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {meta.abilityOrders.length > 0 && (
            <div className="mt-3">
              <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
                Ordem de habilidades mais usada
              </h5>
              <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2 3xl:grid-cols-3">
                {meta.abilityOrders.map((order, i) => (
                  <li key={i} className="rounded-xl bg-[var(--surface-2)] px-3 py-2.5">
                    <p className="text-sm font-bold text-[var(--text)]">
                      Abertura:{" "}
                      {order.abilities
                        .slice(0, 3)
                        .map((a) => a.name)
                        .join(" → ")}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
                      {formatCount(order.matches)} partidas · {formatPct(order.winRate)} de
                      vitórias
                      {order.avgUpgradeTimesS && order.avgUpgradeTimesS.length > 0
                        ? ` · 1º upgrade em média aos ${Math.round(order.avgUpgradeTimesS[0] ?? 0)}s`
                        : ""}
                    </p>
                    <div className="mt-2 flex gap-1 overflow-x-auto pb-0.5">
                      {order.abilities.map((ability, step) => (
                        <span
                          key={`${ability.itemId}-${step}`}
                          className="relative shrink-0"
                          title={`${step + 1}. ${ability.name}${order.avgUpgradeTimesS?.[step] !== undefined ? ` — em média aos ${Math.round(order.avgUpgradeTimesS[step] ?? 0)}s` : ""}`}
                        >
                          {ability.iconUrl ? (
                            <img
                              src={ability.iconUrl}
                              alt={ability.name}
                              className="h-8 w-8 rounded-lg bg-[var(--border)] object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface)] text-[10px] font-bold text-[var(--dim)]">
                              {step + 1}
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className="absolute -left-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-[9px] font-bold text-white"
                          >
                            {step + 1}
                          </span>
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {maxFirstQuery.isPending && !maxFirst ? (
            <p className="mt-3 text-sm text-[var(--dim)]">
              Buscando qual habilidade maxar primeiro…
            </p>
          ) : maxFirst?.available ? (
            <div className="mt-3">
              <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
                Qual habilidade maxar primeiro
              </h5>
              <ul className="grid grid-cols-1 gap-1.5 xl:grid-cols-2 3xl:grid-cols-3">
                {maxFirst.first.map((row, i) => (
                  <li
                    key={row.abilityId}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${
                      i === 0 ? "bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]" : "bg-[var(--surface-2)]"
                    }`}
                  >
                    {row.iconUrl ? (
                      <img
                        src={row.iconUrl}
                        alt={`Ícone de ${row.name}`}
                        className="h-9 w-9 shrink-0 rounded-lg bg-[var(--border)] object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-bold text-[var(--dim)]">
                        {row.name.slice(0, 1)}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-[var(--text)]">
                        {i === 0 && (
                          <span className="mr-1.5 text-[11px] font-bold text-[var(--accent)]">
                            maxar primeiro ·
                          </span>
                        )}
                        {row.name}
                      </span>
                      <span className="block text-xs text-[var(--dim)]">
                        {formatCount(row.matches)} partidas · {formatPct(row.winRate)} de
                        vitórias
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-base font-bold text-[var(--text)]">
                        {formatPct(
                          row.matches /
                            Math.max(
                              maxFirst.first.reduce((s, r) => s + r.matches, 0) +
                                (maxFirst.unmaxed?.matches ?? 0),
                              1,
                            ),
                        )}
                      </span>
                      <span className="block text-[11px] font-semibold text-[var(--dim)]">
                        dos jogadores
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {maxFirst.unmaxed && (
                <p className="mt-1.5 text-xs text-[var(--dim)]">
                  {formatCount(maxFirst.unmaxed.matches)} partidas sem nenhuma habilidade
                  maxada primeiro ({formatPct(maxFirst.unmaxed.winRate)} de vitórias).
                </p>
              )}
            </div>
          ) : maxFirst && !maxFirst.available ? (
            <p className="mt-3 text-sm text-[var(--dim)]">
              {maxFirst.error ?? "Não consegui buscar qual habilidade maxar primeiro agora."}
            </p>
          ) : null}

          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            {windowDate ? `Partidas registradas desde ${windowDate}. ` : ""}Itens caros têm muitas
            vitórias porque quem já está ganhando consegue comprá-los. O impacto desconta isso: compara
            com compras feitas em situação parecida.{own ? " “Você compra” conta todas as suas partidas registradas com o herói." : ""}
          </p>
        </>
      )}
    </div>
  );
}
