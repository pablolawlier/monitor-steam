// Deadlock hero glossary — the "Deadlock" tab (Vercel only).
//
// Pick any of the 44 playable heroes and get everything useful to
// improve with them: official role/difficulty, Season 2 win/pick/KDA
// and ban rate, top items and builds, ability orders and which ability
// to max first, best/worst matchups, best duos, items against a
// specific enemy, and a short practical guide in pt-BR.
//
// Every number comes from the community Deadlock API (no Steam key
// needed — this tab works on the key screen too); every guide point
// comes from the Lab research of 22/12/2026 (see deadlockGuide.ts).
// Ability descriptions are sanitized to plain text server-side and
// are rendered as text here, never as HTML.

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getHeroCounters,
  getHeroMaxFirst,
  getHeroProfile,
  getHeroRoster,
  getHeroSynergy,
  getHeroVsItems,
  loadCachedHeroCounters,
  loadCachedHeroMaxFirst,
  loadCachedHeroProfile,
  loadCachedHeroRoster,
  loadCachedHeroSynergy,
  loadCachedHeroVsItems,
  saveCachedHeroCounters,
  saveCachedHeroMaxFirst,
  saveCachedHeroProfile,
  saveCachedHeroRoster,
  saveCachedHeroSynergy,
  saveCachedHeroVsItems,
  type HeroRosterHero,
} from "./api";
import { formatKda, formatPct } from "./format";
import {
  BuildDetailPanel,
  formatBuyTime,
  slotLabel,
  useHeroMeta,
} from "./DeadlockViews";
import { Icon, ICONS, SectionTitle } from "./ui";
import {
  COMPLEXITY_LABELS,
  GUIDE_SOURCES,
  HERO_TYPE_LABELS,
  heroGuideFor,
} from "./deadlockGuide";
import { abilityPtText, type AbilityPtText } from "./deadlockAbilitiesPt";

// ---------------------------------------------------------------------------
// Hooks (same cache pattern as hero-meta: localStorage first, refresh in
// the background, 12h staleTime — analytics refresh daily upstream).
// ---------------------------------------------------------------------------

function useHeroRoster() {
  const query = useQuery({
    queryKey: ["hero-roster"],
    queryFn: () => getHeroRoster(),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    initialData: () => loadCachedHeroRoster()?.data,
    initialDataUpdatedAt: () => loadCachedHeroRoster()?.savedAt ?? 0,
  });
  useEffect(() => {
    if (query.data) saveCachedHeroRoster(query.data);
  }, [query.data]);
  return query;
}

function useHeroProfile(heroId: number) {
  const query = useQuery({
    queryKey: ["hero-profile", heroId],
    queryFn: () => getHeroProfile({ heroId }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    initialData: () => loadCachedHeroProfile(heroId)?.data,
    initialDataUpdatedAt: () => loadCachedHeroProfile(heroId)?.savedAt ?? 0,
  });
  useEffect(() => {
    if (query.data) saveCachedHeroProfile(heroId, query.data);
  }, [query.data, heroId]);
  return query;
}

function useHeroCounters(heroId: number) {
  const query = useQuery({
    queryKey: ["hero-counters", heroId],
    queryFn: () => getHeroCounters({ heroId }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    initialData: () => loadCachedHeroCounters(heroId)?.data,
    initialDataUpdatedAt: () => loadCachedHeroCounters(heroId)?.savedAt ?? 0,
  });
  useEffect(() => {
    if (query.data) saveCachedHeroCounters(heroId, query.data);
  }, [query.data, heroId]);
  return query;
}

function useHeroSynergy(heroId: number) {
  const query = useQuery({
    queryKey: ["hero-synergy", heroId],
    queryFn: () => getHeroSynergy({ heroId }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    initialData: () => loadCachedHeroSynergy(heroId)?.data,
    initialDataUpdatedAt: () => loadCachedHeroSynergy(heroId)?.savedAt ?? 0,
  });
  useEffect(() => {
    if (query.data) saveCachedHeroSynergy(heroId, query.data);
  }, [query.data, heroId]);
  return query;
}

function useHeroMaxFirst(heroId: number) {
  const query = useQuery({
    queryKey: ["hero-max-first", heroId],
    queryFn: () => getHeroMaxFirst({ heroId }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    initialData: () => loadCachedHeroMaxFirst(heroId)?.data,
    initialDataUpdatedAt: () => loadCachedHeroMaxFirst(heroId)?.savedAt ?? 0,
  });
  useEffect(() => {
    if (query.data) saveCachedHeroMaxFirst(heroId, query.data);
  }, [query.data, heroId]);
  return query;
}

function useHeroVsItems(heroId: number, enemyHeroId: number | null) {
  const query = useQuery({
    queryKey: ["hero-vs-items", heroId, enemyHeroId],
    queryFn: () => getHeroVsItems({ heroId, enemyHeroId: enemyHeroId ?? 0 }),
    staleTime: 12 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    enabled: enemyHeroId !== null,
    initialData: () =>
      enemyHeroId !== null
        ? loadCachedHeroVsItems(heroId, enemyHeroId)?.data
        : undefined,
    initialDataUpdatedAt: () =>
      enemyHeroId !== null
        ? loadCachedHeroVsItems(heroId, enemyHeroId)?.savedAt ?? 0
        : 0,
  });
  useEffect(() => {
    if (query.data && enemyHeroId !== null) {
      saveCachedHeroVsItems(heroId, enemyHeroId, query.data);
    }
  }, [query.data, heroId, enemyHeroId]);
  return query;
}

function formatCount(value: number): string {
  return Math.round(value).toLocaleString("pt-BR");
}

function formatStatValue(value: number): string {
  return Number.isInteger(value)
    ? formatCount(value)
    : value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function complexityDots(complexity: number | null): string {
  if (complexity === null) return "—";
  return "●".repeat(complexity) + "○".repeat(Math.max(4 - complexity, 0));
}

type RosterSort = "winrate" | "pickrate" | "nome" | "dificuldade";

/** The Doorman is the owner's most played hero — the tab opens on him. */
const DEFAULT_HERO_ID = 69;

/**
 * Ability text in pt-BR when a translation exists, falling back to the
 * original English per field — description, tier 2 and tier 3 resolve
 * independently, so a missing tier translation never hides the others.
 * Ability names stay in English, as in the game.
 */
function abilityText(
  ability: { abilityId: number; description: string; tier2: string | null; tier3: string | null },
): AbilityPtText {
  const pt = abilityPtText(ability.abilityId);
  return {
    description: pt?.description ?? ability.description,
    tier2: pt?.tier2 ?? ability.tier2,
    tier3: pt?.tier3 ?? ability.tier3,
  };
}

// ---------------------------------------------------------------------------
// Hero selector: search + sort + grid of all 44 playable heroes.
// ---------------------------------------------------------------------------

function HeroSelector({
  heroes,
  selectedId,
  onSelect,
}: {
  heroes: HeroRosterHero[];
  selectedId: number;
  onSelect: (heroId: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<RosterSort>("winrate");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? heroes.filter((h) => h.name.toLowerCase().includes(q))
      : [...heroes];
    switch (sort) {
      case "winrate":
        list.sort((a, b) => b.winRate - a.winRate || b.matches - a.matches);
        break;
      case "pickrate":
        list.sort((a, b) => b.pickRate - a.pickRate);
        break;
      case "nome":
        list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        break;
      case "dificuldade":
        list.sort(
          (a, b) =>
            (a.complexity ?? 99) - (b.complexity ?? 99) || b.winRate - a.winRate,
        );
        break;
    }
    return list;
  }, [heroes, search, sort]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="glossary-search" className="sr-only">
          Buscar herói
        </label>
        <input
          id="glossary-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar herói…"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
        <label className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
          Ordenar
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as RosterSort)}
            aria-label="Ordenar heróis"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-sm font-semibold text-[var(--text)]"
          >
            <option value="winrate">Maior taxa de vitória</option>
            <option value="pickrate">Mais escolhidos</option>
            <option value="nome">Nome (A–Z)</option>
            <option value="dificuldade">Dificuldade</option>
          </select>
        </label>
      </div>
      {filtered.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          Nenhum herói com esse nome — tenta outra busca.
        </p>
      ) : (
        <div
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
          role="group"
          aria-label="Selecionar herói"
        >
          {filtered.map((h) => {
            const active = h.heroId === selectedId;
            return (
              <button
                key={h.heroId}
                type="button"
                onClick={() => onSelect(h.heroId)}
                aria-pressed={active}
                aria-label={`${h.name}, ${formatPct(h.winRate)} de vitórias, ${formatPct(h.pickRate)} de escolha`}
                className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                  active
                    ? "bg-[var(--accent)] text-[var(--on-accent)]"
                    : "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)]"
                }`}
              >
                {h.iconUrl ? (
                  <img
                    src={h.iconUrl}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-mono font-bold ${
                      active ? "bg-black/20" : "bg-[var(--surface)] text-[var(--dim)]"
                    }`}
                  >
                    {h.name.slice(0, 1)}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-extrabold leading-tight">
                    {h.name}
                  </span>
                  <span
                    className={`block text-[11px] font-semibold leading-tight ${
                      active ? "opacity-80" : "text-[var(--dim)]"
                    }`}
                  >
                    {formatPct(h.winRate)} vitórias · {formatPct(h.pickRate)} escolha
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero header: identity + Season 2 stats.
// ---------------------------------------------------------------------------

function HeroHeader({ hero }: { hero: HeroRosterHero }) {
  const profileQuery = useHeroProfile(hero.heroId);
  const profile = profileQuery.data;
  const [loreOpen, setLoreOpen] = useState(false);
  const roleLabel = hero.heroType ? HERO_TYPE_LABELS[hero.heroType] ?? hero.heroType : null;
  const stats: { value: string; label: string }[] = [
    { value: formatPct(hero.winRate), label: "taxa de vitória" },
    { value: formatPct(hero.pickRate), label: "taxa de escolha" },
    { value: formatKda(hero.kda), label: "KDA médio" },
    {
      value: hero.banRate !== null ? formatPct(hero.banRate) : "—",
      label: "taxa de banimento",
    },
    { value: formatCount(hero.matches), label: "partidas" },
    {
      value: `${formatStatValue(hero.avgKills)}/${formatStatValue(hero.avgDeaths)}/${formatStatValue(hero.avgAssists)}`,
      label: "abates/mortes/assist. por partida",
    },
    {
      value: formatPct(hero.accuracy),
      label: "precisão dos tiros",
    },
  ];
  return (
    <div>
      <div className="flex items-start gap-4">
        {hero.cardUrl ? (
          <img
            src={hero.cardUrl}
            alt={`Arte de ${hero.name}`}
            className="h-24 w-24 shrink-0 rounded-2xl object-cover sm:h-28 sm:w-28"
          />
        ) : hero.iconUrl ? (
          <img
            src={hero.iconUrl}
            alt={`Retrato de ${hero.name}`}
            className="h-24 w-24 shrink-0 rounded-2xl object-cover"
          />
        ) : null}
        <div className="min-w-0">
          <h3 className="text-2xl font-black leading-tight tracking-tight text-[var(--text)]">
            {hero.name}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            {roleLabel && (
              <span className="rounded-full bg-[var(--accent)] px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-[var(--on-accent)]">
                {roleLabel}
              </span>
            )}
            {hero.complexity !== null && (
              <span
                className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 font-mono text-[11px] font-bold text-[var(--text)]"
                title={`Dificuldade ${hero.complexity} de 4 (${COMPLEXITY_LABELS[hero.complexity] ?? ""})`}
              >
                {complexityDots(hero.complexity)} {COMPLEXITY_LABELS[hero.complexity] ?? ""}
              </span>
            )}
            {hero.gunTag && (
              <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-[11px] font-bold text-[var(--dim)]">
                {hero.gunTag}
              </span>
            )}
          </p>
          {hero.tags.length > 0 && (
            <p className="mt-1.5 text-xs font-semibold text-[var(--dim)]">
              {hero.tags.join(" · ")}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl bg-[var(--surface-2)] px-3 py-3 text-center">
            <p className="text-xl font-bold text-[var(--text)]">{stat.value}</p>
            <p className="mt-0.5 text-[11px] font-semibold leading-tight text-[var(--dim)]">
              {stat.label}
            </p>
          </div>
        ))}
      </div>

      {profileQuery.isPending && !profile ? (
        <p className="mt-3 text-sm text-[var(--dim)]">Buscando perfil do herói…</p>
      ) : profile?.available ? (
        <>
          {(profile.startingStats.length > 0 || profile.levelUp.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {profile.startingStats.map((s) => (
                <span
                  key={s.label}
                  className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs font-bold text-[var(--text)]"
                >
                  {s.label}: <span className="font-mono">{formatStatValue(s.value)}</span>
                </span>
              ))}
              {profile.levelUp.map((s) => (
                <span
                  key={s.label}
                  className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs font-bold text-[var(--text)]"
                >
                  {s.label}:{" "}
                  <span className="font-mono">
                    +{formatStatValue(s.value)}
                  </span>
                </span>
              ))}
            </div>
          )}
          {profile.lore && (
            <div className="mt-3 rounded-xl bg-[var(--surface-2)] px-3 py-3">
              <button
                type="button"
                onClick={() => setLoreOpen((open) => !open)}
                aria-expanded={loreOpen}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <span className="text-sm font-extrabold text-[var(--text)]">
                  História do herói
                </span>
                <span aria-hidden="true" className="font-mono text-sm font-bold text-[var(--dim)]">
                  {loreOpen ? "▾" : "▸"}
                </span>
              </button>
              {loreOpen && (
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--dim)]">
                  {profile.lore}
                </p>
              )}
            </div>
          )}
          {profile.abilities.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-extrabold text-[var(--text)]">Habilidades</h4>
              <ul className="space-y-2">
                {profile.abilities.map((ability, i) => {
                  const text = abilityText(ability);
                  return (
                  <li
                    key={ability.abilityId}
                    className="rounded-xl bg-[var(--surface-2)] px-3 py-3"
                  >
                    <div className="flex items-center gap-3">
                      {ability.iconUrl ? (
                        <img
                          src={ability.iconUrl}
                          alt={`Ícone de ${ability.name}`}
                          className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
                          {i + 1}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-extrabold text-[var(--text)]">
                          {ability.name}
                          {ability.startTrained && (
                            <span className="rounded-full bg-[var(--green)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#14240a]">
                              inicial
                            </span>
                          )}
                          {i === profile.abilities.length - 1 && (
                            <span className="rounded-full bg-[var(--amber)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#241a02]">
                              ultimate
                            </span>
                          )}
                        </p>
                        {ability.properties.length > 0 && (
                          <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">
                            {ability.properties.map((p) => `${p.label} ${p.value}`).join(" · ")}
                          </p>
                        )}
                      </div>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--dim)]">
                      {text.description}
                    </p>
                    {(text.tier2 || text.tier3) && (
                      <div className="mt-2 space-y-1 border-t border-[var(--border)] pt-2">
                        {text.tier2 && (
                          <p className="text-xs leading-relaxed text-[var(--dim)]">
                            <span className="font-bold text-[var(--text)]">Upgrade 2: </span>
                            {text.tier2}
                          </p>
                        )}
                        {text.tier3 && (
                          <p className="text-xs leading-relaxed text-[var(--dim)]">
                            <span className="font-bold text-[var(--text)]">Upgrade 3: </span>
                            {text.tier3}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-[var(--dim)]">
                Descrições e upgrades traduzidos para pt-BR — os nomes das habilidades
                ficam em inglês, como no jogo. Quando não há tradução para uma
                habilidade, o texto original em inglês aparece no lugar.
              </p>
            </div>
          )}
        </>
      ) : profile && !profile.available ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {profile.error ?? "Não consegui buscar o perfil desse herói agora."}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Meta: top items, top builds, ability orders, max-first.
// Reuses the hero-meta op (same data as "Builds e itens do meta") and
// the shared BuildDetailPanel — but without the "você" column: the
// glossary works with no Steam profile at all.
// ---------------------------------------------------------------------------

type ItemSort = "escolha" | "winrate";

function MetaSection({ hero }: { hero: HeroRosterHero }) {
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
    else list.sort((a, b) => b.pickRate - a.pickRate);
    return list;
  }, [meta, itemSort]);

  const windowDate = meta?.windowStart
    ? new Date(meta.windowStart).toLocaleDateString("pt-BR")
    : null;

  return (
    <div>
      <h4 className="mb-1 text-sm font-extrabold text-[var(--text)]">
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
                Toca numa build pra ver o ID e os itens dela.
              </p>
              <ul className="grid gap-2 lg:grid-cols-2">
                {meta.builds.map((build, i) => {
                  const open = openBuildId === build.buildId;
                  return (
                    <li key={build.buildId}>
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
                          className="shrink-0 font-mono text-xs font-bold text-[var(--dim)]"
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
                          className="shrink-0 font-mono text-sm font-bold text-[var(--dim)]"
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
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm font-semibold text-[var(--text)]"
                  >
                    <option value="escolha">Mais escolhidos</option>
                    <option value="winrate">Maior taxa de vitória</option>
                  </select>
                </label>
              </div>
              <ul className="space-y-1.5">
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
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
                            {item.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-[var(--text)]">
                            <span className="mr-1.5 font-mono text-xs text-[var(--dim)]">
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
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(item.pickRate * 100, 100)}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-[var(--dim)]">
                        {formatPct(item.winRate)} de vitórias quando comprado
                        {buyTime ? ` · compra média ${buyTime}` : ""}
                        {item.sellRate !== null && item.sellRate !== undefined
                          ? ` · vendido em ${formatPct(item.sellRate)} das compras`
                          : ""}
                      </p>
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
              <ul className="grid gap-2 lg:grid-cols-2">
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
                              className="h-8 w-8 rounded-lg object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface)] font-mono text-[10px] font-bold text-[var(--dim)]">
                              {step + 1}
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            className="absolute -left-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 font-mono text-[9px] font-bold text-white"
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
              <ul className="space-y-1.5">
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
                        className="h-9 w-9 shrink-0 rounded-lg object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
                        {row.name.slice(0, 1)}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-[var(--text)]">
                        {i === 0 && (
                          <span className="mr-1.5 font-mono text-[11px] font-bold uppercase text-[var(--accent)]">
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
            Meta da temporada atual
            {windowDate ? ` (desde ${windowDate})` : ""}, da API comunitária do
            Deadlock (deadlock-api.com) — amostra das partidas registradas, atualizada
            diariamente. A % de escolha divide as partidas em que o item foi comprado
            pelo total de partidas com o herói no mesmo período.
          </p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Matchups: worst/best confrontos + best duos + items vs a specific enemy.
// Enemy names/icons come from the roster (already loaded) — the proxy
// returns ids only, so no extra assets fetch per hero.
// ---------------------------------------------------------------------------

function MatchupRow({
  enemy,
  winRate,
  matches,
  kda,
  enemyKda,
  soulDiff,
  tone,
  onPickEnemy,
  picked,
}: {
  enemy: HeroRosterHero | undefined;
  winRate: number;
  matches: number;
  kda: number;
  enemyKda: number;
  soulDiff: number;
  tone: "bad" | "good";
  onPickEnemy: (heroId: number) => void;
  picked: boolean;
}) {
  const name = enemy?.name ?? "Herói desconhecido";
  return (
    <li>
      <button
        type="button"
        onClick={() => enemy && onPickEnemy(enemy.heroId)}
        aria-expanded={picked}
        aria-label={`Ver itens contra ${name}: ${formatPct(winRate)} de vitórias em ${formatCount(matches)} partidas`}
        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
          picked
            ? "bg-[var(--surface-2)] ring-2 ring-[var(--accent)]"
            : "bg-[var(--surface-2)] hover:bg-[var(--surface)]"
        }`}
      >
        {enemy?.iconUrl ? (
          <img
            src={enemy.iconUrl}
            alt=""
            className="h-10 w-10 shrink-0 rounded-lg object-cover"
            loading="lazy"
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
            {name.slice(0, 1)}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-[var(--text)]">{name}</span>
          <span className="block text-xs text-[var(--dim)]">
            {formatCount(matches)} partidas · KDA {formatKda(kda)} vs {formatKda(enemyKda)}
            {soulDiff !== 0
              ? ` · ${soulDiff > 0 ? "+" : "−"}${formatCount(Math.abs(soulDiff))} almas/partida`
              : ""}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span
            className="block text-base font-bold"
            style={{ color: tone === "bad" ? "#e5484d" : "#7fb800" }}
          >
            {formatPct(winRate)}
          </span>
          <span className="block text-[11px] font-semibold text-[var(--dim)]">vitórias</span>
        </span>
      </button>
    </li>
  );
}

function MatchupsSection({
  hero,
  rosterById,
}: {
  hero: HeroRosterHero;
  rosterById: Map<number, HeroRosterHero>;
}) {
  const countersQuery = useHeroCounters(hero.heroId);
  const synergyQuery = useHeroSynergy(hero.heroId);
  const [vsEnemyId, setVsEnemyId] = useState<number | null>(null);
  const vsItemsQuery = useHeroVsItems(hero.heroId, vsEnemyId);
  useEffect(() => {
    setVsEnemyId(null);
  }, [hero.heroId]);
  const counters = countersQuery.data;
  const synergy = synergyQuery.data;
  const vsEnemy = vsEnemyId !== null ? rosterById.get(vsEnemyId) : undefined;
  const vsItems = vsItemsQuery.data;

  return (
    <div>
      <h4 className="mb-1 text-sm font-extrabold text-[var(--text)]">
        Confrontos — contra quem {hero.name} ganha e perde
      </h4>
      <p className="mb-2 text-xs text-[var(--dim)]">
        Taxa de vitória do herói contra cada inimigo na mesma lane, na temporada atual. Toca num
        inimigo pra ver os itens que mais vencem contra ele.
      </p>
      {countersQuery.isPending && !counters ? (
        <p className="text-sm text-[var(--dim)]">Buscando confrontos…</p>
      ) : !counters?.available ? (
        <p className="text-sm text-[var(--dim)]">
          {counters?.error ?? "Não consegui buscar os confrontos desse herói agora."}
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
              Piores confrontos
            </h5>
            <ul className="space-y-1.5">
              {counters.worst.map((row) => (
                <MatchupRow
                  key={row.enemyHeroId}
                  enemy={rosterById.get(row.enemyHeroId)}
                  winRate={row.winRate}
                  matches={row.matches}
                  kda={row.kda}
                  enemyKda={row.enemyKda}
                  soulDiff={row.soulDiffPerMatch}
                  tone="bad"
                  onPickEnemy={(id) => setVsEnemyId(vsEnemyId === id ? null : id)}
                  picked={vsEnemyId === row.enemyHeroId}
                />
              ))}
            </ul>
          </div>
          <div>
            <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
              Melhores confrontos
            </h5>
            <ul className="space-y-1.5">
              {counters.best.map((row) => (
                <MatchupRow
                  key={row.enemyHeroId}
                  enemy={rosterById.get(row.enemyHeroId)}
                  winRate={row.winRate}
                  matches={row.matches}
                  kda={row.kda}
                  enemyKda={row.enemyKda}
                  soulDiff={row.soulDiffPerMatch}
                  tone="good"
                  onPickEnemy={(id) => setVsEnemyId(vsEnemyId === id ? null : id)}
                  picked={vsEnemyId === row.enemyHeroId}
                />
              ))}
            </ul>
          </div>
        </div>
      )}

      {vsEnemyId !== null && (
        <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-extrabold text-[var(--text)]">
                Itens de {hero.name} contra {vsEnemy?.name ?? "esse herói"}
              </p>
              <p className="mt-0.5 text-xs text-[var(--dim)]">
                Os itens mais comprados com {hero.name} nas partidas contra{" "}
                {vsEnemy?.name ?? "esse herói"}, com a taxa de vitória de cada um.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVsEnemyId(null)}
              aria-label="Fechar itens contra esse herói"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text)]"
            >
              <Icon path={ICONS.x} />
            </button>
          </div>
          {vsItemsQuery.isPending && !vsItems ? (
            <p className="mt-2 text-sm text-[var(--dim)]">Buscando itens…</p>
          ) : !vsItems?.available ? (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {vsItems?.error ?? "Não consegui buscar os itens contra esse herói agora."}
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {vsItems.items.map((item, i) => {
                const buyTime = formatBuyTime(item.avgBuyTimeS);
                return (
                  <li
                    key={item.itemId}
                    className="flex items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 py-2.5"
                  >
                    {item.iconUrl ? (
                      <img
                        src={item.iconUrl}
                        alt={`Ícone de ${item.name}`}
                        className="h-9 w-9 shrink-0 rounded-lg object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
                        {item.name.slice(0, 1)}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-[var(--text)]">
                        <span className="mr-1.5 font-mono text-xs text-[var(--dim)]">
                          #{i + 1}
                        </span>
                        {item.name}
                      </span>
                      <span className="block text-xs text-[var(--dim)]">
                        {slotLabel(item.slotType)}
                        {item.tier ? ` · tier ${item.tier}` : ""}
                        {buyTime ? ` · compra média ${buyTime}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-base font-bold text-[var(--text)]">
                        {formatPct(item.winRate)}
                      </span>
                      <span className="block text-[11px] font-semibold text-[var(--dim)]">
                        {formatCount(item.matches)} partidas
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {synergyQuery.isPending && !synergy ? (
        <p className="mt-3 text-sm text-[var(--dim)]">Buscando melhores duplas…</p>
      ) : synergy?.available ? (
        <div className="mt-3">
          <h5 className="mb-2 text-sm font-extrabold text-[var(--text)]">
            Melhores duplas de lane — com quem jogar
          </h5>
          <ul className="space-y-1.5">
            {synergy.topDuos.map((duo) => {
              const other = rosterById.get(duo.otherHeroId);
              return (
                <li
                  key={duo.otherHeroId}
                  className="flex items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 py-2.5"
                >
                  {other?.iconUrl ? (
                    <img
                      src={other.iconUrl}
                      alt=""
                      className="h-10 w-10 shrink-0 rounded-lg object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] font-mono font-bold text-[var(--dim)]">
                      {(other?.name ?? "?").slice(0, 1)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-[var(--text)]">
                      {hero.name} + {other?.name ?? "Herói desconhecido"}
                    </span>
                    <span className="block text-xs text-[var(--dim)]">
                      {formatCount(duo.matches)} partidas juntos
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-base font-bold text-[var(--text)]">
                      {formatPct(duo.winRate)}
                    </span>
                    <span className="block text-[11px] font-semibold text-[var(--dim)]">
                      vitórias
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : synergy && !synergy.available ? (
        <p className="mt-3 text-sm text-[var(--dim)]">
          {synergy.error ?? "Não consegui buscar as duplas desse herói agora."}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Guide: short practical pt-BR text, per hero type, from the research.
// ---------------------------------------------------------------------------

function GuideSection({ hero }: { hero: HeroRosterHero }) {
  const guide = heroGuideFor(hero.heroType);
  return (
    <div>
      <h4 className="mb-1 text-sm font-extrabold text-[var(--text)]">
        Como jogar de {hero.name}
      </h4>
      <p className="mb-3 text-sm leading-relaxed text-[var(--dim)]">{guide.roleLine}</p>
      <div className="space-y-4">
        {guide.sections.map((section) => (
          <div key={section.title}>
            <h5 className="mb-1.5 text-sm font-extrabold text-[var(--text)]">
              {section.title}
            </h5>
            <ul className="space-y-1.5">
              {section.points.map((point) => (
                <li
                  key={point}
                  className="flex gap-2 text-sm leading-relaxed text-[var(--dim)]"
                >
                  <span aria-hidden="true" className="shrink-0 font-bold text-[var(--accent)]">
                    ·
                  </span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">{GUIDE_SOURCES}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The tab.
// ---------------------------------------------------------------------------

export function DeadlockGlossary() {
  const rosterQuery = useHeroRoster();
  const [heroId, setHeroId] = useState<number>(DEFAULT_HERO_ID);
  const roster = rosterQuery.data;
  const heroes = roster?.heroes ?? [];
  const hero = heroes.find((h) => h.heroId === heroId) ?? heroes[0] ?? null;
  const rosterById = useMemo(
    () => new Map(heroes.map((h) => [h.heroId, h])),
    [heroes],
  );
  const windowDate = roster?.windowStart
    ? new Date(roster.windowStart).toLocaleDateString("pt-BR")
    : null;

  return (
    <div className="space-y-6">
      <section>
        <SectionTitle
          right={
            <span className="font-mono text-sm font-semibold text-[var(--dim)]">
              Season 2
            </span>
          }
        >
          Glossário de Deadlock
        </SectionTitle>
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          Escolhe um herói pra ver tudo sobre ele: papel e dificuldade oficiais, taxa de
          vitória, itens e builds do meta, ordem de habilidades, contra quem ele ganha e
          perde, melhores duplas e um guia curto de como jogar. Funciona sem a chave da
          Steam — os dados vêm da API comunitária do Deadlock.
        </p>
        <p className="mt-1 text-xs text-[var(--dim)]">
          Ranked Beta Season 2 (05/11/2026–11/03/2027), patch de balanceamento 30/11/2026
          {windowDate ? ` · dados desde ${windowDate}` : ""} · amostra das partidas
          registradas, atualizada diariamente.
        </p>
      </section>

      {rosterQuery.isPending && !roster ? (
        <p className="text-sm text-[var(--dim)]">Buscando a lista de heróis…</p>
      ) : !roster?.available || heroes.length === 0 ? (
        <p className="text-sm text-[var(--dim)]">
          {roster?.error ?? "Não consegui buscar a lista de heróis agora."}
        </p>
      ) : (
        <>
          <HeroSelector
            heroes={heroes}
            selectedId={hero?.heroId ?? DEFAULT_HERO_ID}
            onSelect={setHeroId}
          />
          {hero && (
            <div className="space-y-6">
              <section className="rounded-3xl bg-[var(--surface)] p-5">
                <HeroHeader hero={hero} />
              </section>
              <section className="rounded-3xl bg-[var(--surface)] p-5">
                <MetaSection hero={hero} />
              </section>
              <section className="rounded-3xl bg-[var(--surface)] p-5">
                <MatchupsSection hero={hero} rosterById={rosterById} />
              </section>
              <section className="rounded-3xl bg-[var(--surface)] p-5">
                <GuideSection hero={hero} />
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
