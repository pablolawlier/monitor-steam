import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAchievements } from "./api";
import {
  DEADLOCK_APPID,
  formatHours,
  formatHoursLong,
  formatKda,
  formatPct,
  relativeTime,
  type Dashboard,
  type Game,
} from "./format";
import { CARD_SIZES, drawCard, type CardFormat, type CardTheme } from "./card";
import { Icon, ICONS, LabelIcon, Modal } from "./ui";
import { Link } from "./router";
import { DeadlockSection, useDeadlockStats } from "./DeadlockViews";
import deadlockPosterUrl from "./assets/deadlock-poster.jpg";

// ---------------------------------------------------------------------------
// Card tab
// ---------------------------------------------------------------------------

const HEADLINE_PRESETS = ["Jogando agora", "Última sessão", "Sessão de hoje", "Meu jogo do momento", "Dev log: jogando"];

export function CardTab({
  dashboard,
  game,
  onSelectGame,
  setNotice,
  steamId,
  apiKey,
}: {
  dashboard: Dashboard;
  game: Game;
  onSelectGame: (appid: number) => void;
  setNotice: (text: string) => void;
  steamId: string;
  apiKey?: string;
}) {
  const profile = dashboard.profile;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [format, setFormat] = useState<CardFormat>("retrato");
  const [theme, setTheme] = useState<CardTheme>("steam");
  const playingThis = profile?.currentAppid === game.appid;
  const [headline, setHeadline] = useState(playingThis ? "Jogando agora" : "Última sessão");
  const [show2weeks, setShow2weeks] = useState(true);
  const [showAchievements, setShowAchievements] = useState(true);
  const [showLastPlayed, setShowLastPlayed] = useState(true);
  const [showDeadlockStats, setShowDeadlockStats] = useState(true);
  const [showTopHeroes, setShowTopHeroes] = useState(true);
  const [showTopItems, setShowTopItems] = useState(true);
  const [showPatrons, setShowPatrons] = useState(true);
  const [showRecentForm, setShowRecentForm] = useState(true);
  const [busy, setBusy] = useState(false);
  const isDeadlock = game.appid === DEADLOCK_APPID;

  useEffect(() => {
    setHeadline(playingThis ? "Jogando agora" : "Última sessão");
  }, [game.appid, playingThis]);

  const achievements = useQuery({
    queryKey: ["achievements", steamId, game.appid],
    queryFn: () => getAchievements({ steamId, appid: game.appid, apiKey }),
    staleTime: 5 * 60 * 1000,
    enabled: !isDeadlock,
  });
  const deadlock = useDeadlockStats(isDeadlock, steamId);
  const deadlockStats = isDeadlock && deadlock.data?.available ? deadlock.data : null;
  const topHeroes = deadlockStats?.heroes.slice(0, 3) ?? [];
  const topItems = deadlockStats?.items.slice(0, 3) ?? [];
  const patrons = deadlockStats?.patrons ?? null;
  const recentForm = deadlockStats?.recentForm ?? null;

  const sortedGames = useMemo(
    () =>
      [...dashboard.games].sort(
        (a, b) =>
          b.playtime2weeks - a.playtime2weeks ||
          (b.rtimeLastPlayed ?? 0) - (a.rtimeLastPlayed ?? 0) ||
          b.playtimeForever - a.playtimeForever,
      ),
    [dashboard.games],
  );

  const achUnlocked = achievements.data?.unlocked ?? game.achievementsUnlocked;
  const achTotal = achievements.data?.total ?? game.achievementsTotal;

  const stats = useMemo(() => {
    const list = [{ value: formatHours(game.playtimeForever), label: "horas no total" }];
    if (deadlockStats && showDeadlockStats) {
      list.push({ value: formatPct(deadlockStats.winRate), label: "de vitórias" });
      list.push({ value: String(deadlockStats.matches), label: "partidas" });
      list.push({ value: formatKda(deadlockStats.kda), label: "KDA" });
      return list.slice(0, 4);
    }
    if (show2weeks && game.playtime2weeks > 0) {
      list.push({ value: formatHours(game.playtime2weeks), label: "últimas 2 semanas" });
    }
    if (showAchievements && achTotal !== null && achTotal > 0) {
      list.push({ value: `${achUnlocked ?? 0}/${achTotal}`, label: "conquistas" });
    }
    if (showLastPlayed) {
      list.push({
        value: playingThis ? "agora" : game.rtimeLastPlayed ? relativeTime(game.rtimeLastPlayed).replace("há ", "") : "—",
        label: playingThis ? "jogando" : "última sessão",
      });
    }
    return list.slice(0, 4);
  }, [game, deadlockStats, showDeadlockStats, show2weeks, showAchievements, showLastPlayed, achUnlocked, achTotal, playingThis]);

  useEffect(() => {
    if (!profile || !canvasRef.current) return;
    let cancelled = false;
    const footer = profile.profileUrl
      ? profile.profileUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")
      : "steamcommunity.com";
    drawCard(
      canvasRef.current,
      {
        headline: headline.trim() || "Jogando agora",
        personaName: profile.personaName,
        playing: playingThis,
        gameName: game.name,
        genres: game.genres,
        stats,
        footer,
        footerRight: deadlockStats && showDeadlockStats ? "DEADLOCK · API COMUNITÁRIA" : "STEAM",
        heroUrl: game.heroUrl,
        capsuleUrl: game.capsuleUrl,
        // Deadlock card background: the green poster the user sent,
        // instead of the vertical Steam capsule (kept as fallback).
        backgroundUrl: isDeadlock ? deadlockPosterUrl : null,
        avatarUrl: profile.avatarUrl,
        topHeroes:
          showTopHeroes && topHeroes.length > 0
            ? topHeroes.map((h) => ({
                name: h.name,
                line: `${h.matches} partidas · ${formatPct(h.winRate)} vitórias`,
                imageUrl: h.cardUrl ?? h.iconUrl,
              }))
            : null,
        topItems:
          showTopItems && topItems.length > 0
            ? topItems.map((item) => ({
                name: item.name,
                line: `${item.matches}/${deadlockStats?.itemsMatchesCovered ?? 0} partidas`,
                slotType: item.slotType,
                imageUrl: item.iconUrl,
              }))
            : null,
        topItemsMatchesCovered: deadlockStats?.itemsMatchesCovered ?? 0,
        patrons: showPatrons ? patrons : null,
        recentForm: showRecentForm ? recentForm : null,
      },
      format,
      theme,
    ).catch(() => {
      if (!cancelled) setNotice("Não consegui desenhar o card com essa arte.");
    });
    return () => {
      cancelled = true;
    };
  }, [profile, game, headline, stats, format, theme, playingThis, setNotice, deadlockStats, showDeadlockStats, topHeroes, showTopHeroes, topItems, showTopItems, patrons, showPatrons, recentForm, showRecentForm]);

  async function canvasBlob(): Promise<Blob | null> {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  const fileName = `card-${game.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;

  async function download() {
    setBusy(true);
    try {
      const blob = await canvasBlob();
      if (!blob) throw new Error("sem imagem");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNotice(`Card de ${game.name} baixado em PNG (${CARD_SIZES[format].w}×${CARD_SIZES[format].h}).`);
    } catch {
      setNotice("Não consegui baixar o card. Tenta de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    setBusy(true);
    try {
      const blob = await canvasBlob();
      if (!blob) throw new Error("sem imagem");
      const file = new File([blob], fileName, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${game.name} — ${formatHours(game.playtimeForever)} jogadas`,
        });
      } else {
        await download();
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setNotice("Compartilhar não rolou aqui — baixei o PNG pra você.");
      await download();
    } finally {
      setBusy(false);
    }
  }

  async function copyImage() {
    setBusy(true);
    try {
      const blob = await canvasBlob();
      if (!blob || !navigator.clipboard?.write) throw new Error("sem suporte");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setNotice("Card copiado. É só colar onde quiser.");
    } catch {
      setNotice("Copiar imagem não é suportado aqui — usa o baixar.");
    } finally {
      setBusy(false);
    }
  }

  if (!profile) return null;
  const chipClass = (active: boolean) =>
    `rounded-full px-4 py-2.5 text-sm font-bold ${
      active
        ? "bg-[var(--accent)] text-[var(--on-accent)] hover:brightness-110"
        : "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface)]"
    }`;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr]">
        <div className="h-fit rounded-[28px] border-2 border-[var(--border)] bg-[var(--surface)] p-3 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.45)] ring-1 ring-[var(--border)]/50 sm:p-4">
          <canvas
            ref={canvasRef}
            width={CARD_SIZES[format].w}
            height={CARD_SIZES[format].h}
            className="mx-auto w-full max-w-[440px] rounded-3xl shadow-2xl"
            role="img"
            aria-label={`Prévia do card de ${game.name}: ${formatHours(game.playtimeForever)} jogadas por ${profile.personaName}`}
          />
          <p className="mt-2 text-center font-mono text-xs text-[var(--dim)]">
            {CARD_SIZES[format].w}×{CARD_SIZES[format].h} PNG
          </p>
        </div>

        <div className="space-y-6">
          <div>
            <label htmlFor="card-game" className="mb-2 flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
              <LabelIcon>
                <Icon path={ICONS.gamepad} className="h-4 w-4" />
              </LabelIcon>
              Jogo do card
            </label>
            <select
              id="card-game"
              value={game.appid}
              onChange={(e) => onSelectGame(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base font-semibold text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              {sortedGames.map((g) => (
                <option key={g.appid} value={g.appid}>
                  {g.name} — {formatHours(g.playtimeForever)}
                  {profile.currentAppid === g.appid ? " · jogando agora" : ""}
                </option>
              ))}
            </select>
            <div className="mt-3 flex flex-wrap gap-2">
              {sortedGames.slice(0, 5).map((g) => (
                <button
                  key={g.appid}
                  type="button"
                  onClick={() => onSelectGame(g.appid)}
                  aria-pressed={g.appid === game.appid}
                  className={chipClass(g.appid === game.appid)}
                >
                  {g.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
              <LabelIcon>
                <Icon path={ICONS.grid} className="h-4 w-4" />
              </LabelIcon>
              Formato
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Formato do card">
              {(Object.keys(CARD_SIZES) as CardFormat[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  aria-pressed={format === f}
                  className={chipClass(format === f)}
                >
                  {CARD_SIZES[f].label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
              <LabelIcon>
                <Icon path={ICONS.drop} className="h-4 w-4" />
              </LabelIcon>
              Tema
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Tema do card">
              {(
                [
                  ["steam", "Azul Steam"],
                  ["verde", "Verde"],
                  ["lab", "Roxo Lab"],
                ] as [CardTheme, string][]
              ).map(([t, label]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  aria-pressed={theme === t}
                  className={chipClass(theme === t)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="card-headline" className="mb-2 flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
              <LabelIcon>
                <span className="text-[15px] font-black leading-none">T</span>
              </LabelIcon>
              Texto do topo
            </label>
            <input
              id="card-headline"
              type="text"
              value={headline}
              maxLength={40}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <div className="mt-2 flex flex-wrap gap-2">
              {HEADLINE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setHeadline(preset)}
                  aria-pressed={headline === preset}
                  className={chipClass(headline === preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-extrabold text-[var(--text)]">
              <span className="flex items-center gap-2">
                <LabelIcon>
                  <Icon path={ICONS.chart} className="h-4 w-4" />
                </LabelIcon>
                Estatísticas no card
              </span>
            </legend>
            <div className="space-y-2">
              {(isDeadlock
                ? [
                    {
                      label: deadlock.isPending
                        ? "Stats do Deadlock (buscando…)"
                        : deadlockStats
                          ? `Vitórias, partidas e KDA (${formatPct(deadlockStats.winRate)} · ${deadlockStats.matches} partidas)`
                          : "Stats do Deadlock (sem dados pra este perfil)",
                      value: showDeadlockStats,
                      set: setShowDeadlockStats,
                      disabled: !deadlockStats,
                    },
                    {
                      label: topHeroes.length > 0
                        ? `Top ${topHeroes.length} heróis no card (${topHeroes.map((h) => h.name).join(", ")})`
                        : "Top 3 heróis no card",
                      value: showTopHeroes,
                      set: setShowTopHeroes,
                      disabled: topHeroes.length === 0,
                    },
                    {
                      label: topItems.length > 0
                        ? `Top ${topItems.length} itens no card (${topItems.map((item) => item.name).join(", ")})`
                        : "Top 3 itens no card",
                      value: showTopItems,
                      set: setShowTopItems,
                      disabled: topItems.length === 0,
                    },
                    {
                      label: patrons
                        ? `Vitórias por patrono no card (Hidden King ${formatPct(patrons.hiddenKing.matches > 0 ? patrons.hiddenKing.wins / patrons.hiddenKing.matches : 0)} · Archmother ${formatPct(patrons.archmother.matches > 0 ? patrons.archmother.wins / patrons.archmother.matches : 0)})`
                        : "Vitórias por patrono no card",
                      value: showPatrons,
                      set: setShowPatrons,
                      disabled: !patrons,
                    },
                    {
                      label: recentForm
                        ? `Forma recente no card (${formatPct(recentForm.wins / recentForm.matches)} nas últimas ${recentForm.matches} · ${recentForm.wins}V – ${recentForm.matches - recentForm.wins}D)`
                        : "Forma recente no card",
                      value: showRecentForm,
                      set: setShowRecentForm,
                      disabled: !recentForm,
                    },
                    { label: "Horas nas últimas 2 semanas", value: show2weeks, set: setShow2weeks, disabled: game.playtime2weeks === 0 || (showDeadlockStats && !!deadlockStats) },
                    { label: "Última sessão", value: showLastPlayed, set: setShowLastPlayed, disabled: showDeadlockStats && !!deadlockStats },
                  ]
                : [
                    { label: "Horas nas últimas 2 semanas", value: show2weeks, set: setShow2weeks, disabled: game.playtime2weeks === 0 },
                    {
                      label: achievements.isPending
                        ? "Conquistas (buscando…)"
                        : achTotal
                          ? `Conquistas (${achUnlocked ?? 0}/${achTotal})`
                          : "Conquistas (sem dados pra este jogo)",
                      value: showAchievements,
                      set: setShowAchievements,
                      disabled: !achTotal,
                    },
                    { label: "Última sessão", value: showLastPlayed, set: setShowLastPlayed, disabled: false },
                  ]
              ).map((item) => (
                <label
                  key={item.label}
                  className={`flex cursor-pointer items-center gap-3 rounded-2xl bg-[var(--surface)] px-4 py-3 text-sm font-semibold text-[var(--text)] ${
                    item.disabled ? "opacity-50" : "hover:bg-[var(--surface-2)]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.value && !item.disabled}
                    disabled={item.disabled}
                    onChange={(e) => item.set(e.target.checked)}
                    className="h-5 w-5 accent-[var(--accent)]"
                  />
                  {item.label}
                </label>
              ))}
            </div>
            {isDeadlock && (
              <p className="mt-2 text-sm text-[var(--dim)]">
                O Deadlock não tem conquistas na Steam — vitórias, partidas, KDA, o top 3 de
                heróis, o top 3 de itens, as vitórias por patrono (Hidden King no lado Âmbar,
                Archmother no Safira) e a forma recente (últimas partidas registradas) vêm da
                API comunitária do Deadlock. Os itens e os patronos
                contam todo o histórico registrado (all time
                {deadlockStats?.itemsMatchesCovered
                  ? `, ${deadlockStats.itemsMatchesCovered} partidas`
                  : ""}
                ), só itens de loja.
              </p>
            )}
          </fieldset>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={download}
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3.5 font-extrabold text-[var(--on-accent)] hover:brightness-110 disabled:opacity-60"
            >
              <Icon path={ICONS.download} className="h-5 w-5" />
              Baixar PNG
            </button>
            <button
              type="button"
              onClick={share}
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--surface-2)] px-4 py-3.5 font-extrabold text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-60"
            >
              <Icon path={ICONS.share} className="h-5 w-5" />
              Compartilhar
            </button>
            <button
              type="button"
              onClick={copyImage}
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--surface-2)] px-4 py-3.5 font-extrabold text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-60"
            >
              <Icon path={ICONS.copy} className="h-5 w-5" />
              Copiar
            </button>
          </div>

          {isDeadlock && (
            <section aria-label="Stats do Deadlock" className="rounded-[20px] bg-[var(--surface)] p-4">
              <h3 className="mb-3 font-extrabold text-[var(--text)]">Seu Deadlock em números</h3>
              <DeadlockSection
                stats={deadlock.data}
                pending={deadlock.isPending}
                setNotice={setNotice}
              />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Library tab + game detail
// ---------------------------------------------------------------------------

export type LibrarySort = "horas" | "recentes" | "nome" | "duas-semanas";

export function LibraryTab({
  dashboard,
  onOpenGame,
}: {
  dashboard: Dashboard;
  onOpenGame: (game: Game) => void;
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<LibrarySort>("horas");
  const games = useMemo(() => {
    const filtered = dashboard.games.filter((g) =>
      g.name.toLowerCase().includes(search.trim().toLowerCase()),
    );
    const sorted = [...filtered];
    switch (sort) {
      case "horas":
        sorted.sort((a, b) => b.playtimeForever - a.playtimeForever);
        break;
      case "recentes":
        sorted.sort((a, b) => (b.rtimeLastPlayed ?? 0) - (a.rtimeLastPlayed ?? 0));
        break;
      case "nome":
        sorted.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        break;
      case "duas-semanas":
        sorted.sort((a, b) => b.playtime2weeks - a.playtime2weeks);
        break;
    }
    return sorted;
  }, [dashboard.games, search, sort]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="flex-1">
          <span className="sr-only">Buscar na biblioteca</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar jogo…"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </label>
        <label>
          <span className="sr-only">Ordenar biblioteca</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as LibrarySort)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base font-semibold text-[var(--text)] outline-none focus:border-[var(--accent)] sm:w-auto"
          >
            <option value="horas">Mais horas</option>
            <option value="duas-semanas">Últimas 2 semanas</option>
            <option value="recentes">Jogados recentemente</option>
            <option value="nome">Nome (A–Z)</option>
          </select>
        </label>
      </div>

      <p className="font-mono text-sm text-[var(--dim)]">
        {games.length} {games.length === 1 ? "jogo" : "jogos"}
        {search.trim() ? ` para “${search.trim()}”` : ""}
      </p>

      {games.length === 0 ? (
        <p className="rounded-[20px] bg-[var(--surface)] px-4 py-8 text-center text-[var(--dim)]">
          Nenhum jogo encontrado com esse nome.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {games.map((game) => (
            <button
              key={game.appid}
              type="button"
              onClick={() => onOpenGame(game)}
              className="overflow-hidden rounded-[20px] bg-[var(--surface)] text-left hover:bg-[var(--surface-2)]"
              aria-label={`Detalhes de ${game.name}, ${formatHours(game.playtimeForever)} jogadas`}
            >
              <span className="relative block aspect-[2/3] bg-[var(--surface-2)]">
                {game.capsuleUrl ? (
                  <img
                    src={game.capsuleUrl}
                    alt={`Capa de ${game.name}`}
                    className="absolute inset-0 h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center font-mono text-5xl font-bold text-[var(--dim)]">
                    {game.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                {dashboard.profile?.currentAppid === game.appid && (
                  <span className="absolute left-2 top-2 rounded-full bg-[#a4d007] px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-[#14240a]">
                    Jogando
                  </span>
                )}
                {game.playtime2weeks > 0 && dashboard.profile?.currentAppid !== game.appid && (
                  <span className="absolute left-2 top-2 rounded-full bg-black/80 px-2.5 py-1 font-mono text-[11px] font-bold text-[#a4d007]">
                    {formatHours(game.playtime2weeks)} · 2 sem
                  </span>
                )}
              </span>
              <span className="block px-3 py-3">
                <span className="block truncate font-bold text-[var(--text)]">{game.name}</span>
                <span className="mt-0.5 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-bold text-[var(--amber)]">
                    {formatHours(game.playtimeForever)}
                  </span>
                  <span className="truncate text-xs text-[var(--dim)]">
                    {game.rtimeLastPlayed ? relativeTime(game.rtimeLastPlayed) : "nunca jogado"}
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function GameDetail({
  game,
  dashboard,
  onClose,
  onGenerateCard,
  setNotice,
  steamId,
  apiKey,
}: {
  game: Game;
  dashboard: Dashboard;
  onClose: () => void;
  onGenerateCard: (game: Game) => void;
  setNotice: (text: string) => void;
  steamId: string;
  apiKey?: string;
}) {
  const isDeadlock = game.appid === DEADLOCK_APPID;
  const achievements = useQuery({
    queryKey: ["achievements", steamId, game.appid],
    queryFn: () => getAchievements({ steamId, appid: game.appid, apiKey }),
    staleTime: 5 * 60 * 1000,
    enabled: !isDeadlock,
  });
  const deadlock = useDeadlockStats(isDeadlock, steamId);
  const unlocked = achievements.data?.unlocked ?? game.achievementsUnlocked;
  const total = achievements.data?.total ?? game.achievementsTotal;
  const playingThis = dashboard.profile?.currentAppid === game.appid;

  return (
    <Modal title={game.name} onClose={onClose} size="wide">
      <div className="space-y-5 sm:space-y-6">
        {(game.heroUrl || game.capsuleUrl) && (
          <img
            src={game.heroUrl ?? game.capsuleUrl ?? undefined}
            alt={`Arte de ${game.name}`}
            className="-mx-5 -mt-4 h-44 w-[calc(100%+2.5rem)] max-w-none object-cover sm:-mx-8 sm:-mt-6 sm:h-64 sm:w-[calc(100%+4rem)]"
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          {playingThis && (
            <span className="rounded-full bg-[#a4d007] px-3 py-1 font-mono text-xs font-bold uppercase text-[#14240a]">
              Jogando agora
            </span>
          )}
          {game.genres.map((genre) => (
            <span
              key={genre}
              className="rounded-full bg-[var(--surface-2)] px-3 py-1 text-xs font-bold text-[var(--dim)]"
            >
              {genre}
            </span>
          ))}
          {game.isFree && (
            <span className="rounded-full bg-[var(--surface-2)] px-3 py-1 text-xs font-bold text-[var(--dim)]">
              Grátis
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            { value: formatHours(game.playtimeForever), label: "horas no total" },
            { value: formatHours(game.playtime2weeks), label: "últimas 2 sem" },
            {
              value: game.rtimeLastPlayed ? relativeTime(game.rtimeLastPlayed) : "—",
              label: "última sessão",
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl bg-[var(--surface-2)] px-2 py-3 sm:py-4">
              <p className="font-mono text-xl font-bold text-[var(--text)] sm:text-2xl">{stat.value}</p>
              <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">{stat.label}</p>
            </div>
          ))}
        </div>

        {game.shortDescription && (
          <p className="text-sm leading-relaxed text-[var(--dim)]">{game.shortDescription}</p>
        )}

        <dl className="space-y-1.5 text-sm">
          {game.releaseDate && (
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--dim)]">Lançamento</dt>
              <dd className="font-semibold text-[var(--text)]">{game.releaseDate}</dd>
            </div>
          )}
          {game.metacritic !== null && (
            <div className="flex justify-between gap-4">
              <dt className="text-[var(--dim)]">Metacritic</dt>
              <dd className="font-mono font-bold text-[var(--text)]">{game.metacritic}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--dim)]">Tempo exato</dt>
            <dd className="font-mono font-semibold text-[var(--text)]">
              {formatHoursLong(game.playtimeForever)}
            </dd>
          </div>
        </dl>

        <div>
          <h3 className="mb-2 flex items-center gap-2 font-extrabold text-[var(--text)]">
            <Icon path={ICONS.trophy} className="h-5 w-5 text-[var(--amber)]" />
            {isDeadlock ? "Stats do Deadlock" : "Conquistas"}
          </h3>
          {isDeadlock && (
            <Link to="/deadlock" className="mb-3 inline-flex min-h-9 items-center text-sm font-bold text-[var(--accent)] underline">
              Ver evolução, rank e meta no hub do Deadlock
            </Link>
          )}
          {isDeadlock ? (
            <DeadlockSection
              stats={deadlock.data}
              pending={deadlock.isPending}
              showMatchExplorer
              showConnectTutorial={false}
              profile={
                dashboard.profile
                  ? {
                      personaName: dashboard.profile.personaName,
                      avatarUrl: dashboard.profile.avatarUrl,
                    }
                  : null
              }
              setNotice={setNotice}
            />
          ) : achievements.isPending ? (
            <p className="text-sm text-[var(--dim)]">Buscando conquistas na Steam…</p>
          ) : achievements.error ? (
            <p className="text-sm text-[var(--dim)]">
              Não consegui buscar as conquistas agora. Tenta abrir de novo em instantes.
            </p>
          ) : achievements.data?.error ? (
            <p className="text-sm text-[var(--dim)]">{achievements.data.error}</p>
          ) : total !== null && total > 0 ? (
            <>
              <div className="flex items-center gap-3">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
                  <div
                    className="h-full rounded-full bg-[var(--amber)]"
                    style={{ width: `${Math.round(((unlocked ?? 0) / total) * 100)}%` }}
                  />
                </div>
                <span className="font-mono text-sm font-bold text-[var(--text)]">
                  {unlocked ?? 0}/{total} · {Math.round(((unlocked ?? 0) / total) * 100)}%
                </span>
              </div>
              {(achievements.data?.recent.length ?? 0) > 0 && (
                <ul className="mt-3 space-y-2">
                  {achievements.data?.recent.map((ach) => (
                    <li key={`${ach.name}-${ach.unlockTime}`} className="flex items-center gap-3">
                      {ach.iconUrl ? (
                        <img
                          src={ach.iconUrl}
                          alt=""
                          className="h-10 w-10 rounded-md object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--amber)]">
                          <Icon path={ICONS.trophy} className="h-5 w-5" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-[var(--text)]">
                          {ach.name}
                        </span>
                        <span className="block text-xs text-[var(--dim)]">
                          desbloqueada {relativeTime(ach.unlockTime)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-[var(--dim)]">Sem conquistas registradas pra este jogo.</p>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => onGenerateCard(game)}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3.5 font-extrabold text-[var(--on-accent)] hover:brightness-110"
          >
            <Icon path={ICONS.card} className="h-5 w-5" />
            Gerar card
          </button>
          <a
            href={`https://store.steampowered.com/app/${game.appid}`}
            target="_blank"
            rel="noreferrer"
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--surface-2)] px-4 py-3.5 font-extrabold text-[var(--text)] hover:bg-[var(--surface)]"
          >
            <Icon path={ICONS.external} className="h-5 w-5" />
            Abrir na Steam
          </a>
        </div>
      </div>
    </Modal>
  );
}
