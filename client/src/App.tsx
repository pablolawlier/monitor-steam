import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  getDashboard,
  loadDailySnapshots,
  recordDailySnapshot,
  refreshSteam,
  resolveProfile,
  type DashboardSnapshot,
} from "./api";
import {
  authLogout,
  authMe,
  authSyncProfiles,
  type AuthMeResponse,
  type PublicUser,
} from "./auth";
import {
  MAX_PROFILES,
  clearLegacyProfiles,
  forgetProfiles,
  loadLegacyProfiles,
  loadProfiles,
  mergeProfiles,
  saveProfiles,
  type SteamUser,
} from "./profiles";
import {
  AdminPanel,
  LoginScreen,
  NotConfiguredScreen,
  PendingScreen,
  RegisterScreen,
  RegisteredScreen,
  RejectedScreen,
} from "./AuthViews";
import { featuredGame, formatDate, type Game } from "./format";
import { formatClock, Icon, ICONS, Modal, SteamMark } from "./ui";
import { DeadlockSection, MonitorTab, useDeadlockStats } from "./DeadlockViews";
import { DeadlockGlossary } from "./DeadlockGlossary";
import { CardTab, GameDetail, LibraryTab } from "./CardLibraryTabs";
import { CompareView } from "./CompareView";
import { AchievementHub } from "./AchievementHub";
import { AchievementsCompare } from "./AchievementsCompare";

export type { SteamUser };

/** Shown until the account's own list loads, and as the first profile of an
 *  account that has none and gave no SteamID when registering. */
const DEFAULT_USER: SteamUser = {
  id: "pabim",
  name: "Pabim",
  steamId: "76561199009613828",
};

/** Which account is open in this browser, so other tabs notice a switch. */
const SESSION_ACCOUNT_KEY = "monitor-steam:session-account";

function setSessionAccount(accountId: string | null): void {
  try {
    if (accountId) localStorage.setItem(SESSION_ACCOUNT_KEY, accountId);
    else localStorage.removeItem(SESSION_ACCOUNT_KEY);
  } catch {
    // storage blocked
  }
}

/** The pre-accounts list has no owner on record. A session that was already
 *  open owns it; after a fresh login only the person can tell. */
function claimLegacyProfiles(me: AuthMeResponse, sessionWasOpen: boolean) {
  const legacy = loadLegacyProfiles();
  if (!legacy) return null;
  const known = [DEFAULT_USER, ...me.profiles].map((p) => p.steamId);
  if (!legacy.users.some((u) => u.apiKey || !known.includes(u.steamId))) {
    clearLegacyProfiles(); // nothing in it that the account does not have
    return null;
  }
  const declinedKey = `monitor-steam:legacy-declined:${me.user.id}`;
  if (!sessionWasOpen) {
    if (localStorage.getItem(declinedKey)) return null;
    const names = legacy.users.map((u) => u.name).join(", ");
    if (!window.confirm(`Este navegador tem perfis Steam salvos antes de separarmos por conta: ${names}. São seus?`)) {
      localStorage.setItem(declinedKey, "1");
      return null;
    }
  }
  return legacy;
}

function newUserId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `u-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function syncPayloadKey(
  profiles: { id: string; name: string; steamId: string }[],
  activeId: string | null,
): string {
  return JSON.stringify([activeId, profiles.map((p) => [p.id, p.name, p.steamId])]);
}

type Tab = "monitor" | "card" | "biblioteca" | "conquistas" | "deadlock";

// ---------------------------------------------------------------------------
// Profiles (multi-user): add / switch / remove Steam users
// ---------------------------------------------------------------------------

/** Display name for a profile that was just resolved, before the
 * dashboard has a chance to return the real persona name. */
function displayNameFromInput(input: string, steamId: string): string {
  const idMatch = input.match(/steamcommunity\.com\/id\/([^/?#]+)/i);
  if (idMatch?.[1]) return decodeURIComponent(idMatch[1]);
  if (/^\d{17}$/.test(input) || /\/profiles\/\d{17}/.test(input)) return `Steam ${steamId}`;
  if (!input.includes("/") && !input.includes(".") && !input.includes(" ")) {
    return input.replace(/^@/, "");
  }
  return `Steam ${steamId}`;
}

function AddProfileForm({
  users,
  onAdded,
  setNotice,
}: {
  users: SteamUser[];
  onAdded: (user: SteamUser) => void;
  setNotice: (text: string) => void;
}) {
  const [profileInput, setProfileInput] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = profileInput.trim();
    const key = apiKey.trim() || undefined;
    if (!input) {
      setError("Cola o link do perfil Steam, o SteamID64 ou o nome personalizado (/id/…).");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const { steamId } = await resolveProfile({ input, apiKey: key });
      let name = displayNameFromInput(input, steamId);
      // Fetch the persona name when the dashboard is reachable; when
      // there is no key (server or user), the profile is still added
      // and the name is corrected once the dashboard loads.
      try {
        const dash = await getDashboard({ steamId, apiKey: key });
        if (dash.profile?.personaName) name = dash.profile.personaName;
      } catch {
        // keep the derived name; the app shows the key form if needed
      }
      const existing = users.find((u) => u.steamId === steamId);
      const user: SteamUser = existing
        ? { ...existing, name, ...(key ? { apiKey: key } : {}) }
        : { id: newUserId(), name, steamId, ...(key ? { apiKey: key } : {}) };
      onAdded(user);
      setNotice(existing ? `${name} atualizado e ativado.` : `${name} adicionado e ativado.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não consegui resolver esse perfil.");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="add-profile" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
          Link do perfil Steam
        </label>
        <input
          id="add-profile"
          type="text"
          inputMode="url"
          autoComplete="off"
          value={profileInput}
          onChange={(e) => setProfileInput(e.target.value)}
          placeholder="steamcommunity.com/profiles/… ou /id/…"
          className={inputClass}
        />
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Aceita o link completo, o SteamID64 ou o nome personalizado (/id/…).
        </p>
      </div>
      <div>
        <label htmlFor="add-key" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
          Chave da API da Steam (opcional)
        </label>
        <input
          id="add-key"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="Cola a chave aqui, se tiver uma"
          className={`${inputClass} font-mono`}
        />
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Só precisa se o servidor não tiver chave configurada — e só vale pra
          resolver nome personalizado (/id/…). Cria grátis em{" "}
          <a
            href="https://steamcommunity.com/dev/apikey"
            target="_blank"
            rel="noreferrer"
            className="font-bold text-[var(--accent)] underline"
          >
            steamcommunity.com/dev/apikey
          </a>{" "}
          logado na sua conta. A chave fica salva só no seu navegador, junto com este perfil.
        </p>
      </div>
      <p className="rounded-xl bg-[var(--surface-2)] px-4 py-3 text-sm text-[var(--dim)]">
        Pra API mostrar os jogos e as horas, deixa o perfil e os &ldquo;Detalhes do jogo&rdquo;
        públicos em <span className="font-bold text-[var(--text)]">Configurações de privacidade</span>{" "}
        da Steam.
      </p>
      {error && (
        <p role="alert" className="rounded-xl bg-[var(--red)]/15 px-4 py-3 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110 disabled:opacity-60"
      >
        {busy ? "Adicionando perfil…" : "Adicionar perfil"}
      </button>
    </form>
  );
}

function ProfilesModal({
  users,
  activeUserId,
  onSwitch,
  onRemove,
  onAdded,
  onClose,
  setNotice,
}: {
  users: SteamUser[];
  activeUserId: string;
  onSwitch: (id: string) => void;
  onRemove: (id: string) => void;
  onAdded: (user: SteamUser) => void;
  onClose: () => void;
  setNotice: (text: string) => void;
}) {
  return (
    <Modal title="Gerenciar perfis" onClose={onClose}>
      <div className="space-y-6">
        <div>
          <h3 className="mb-2 text-sm font-extrabold text-[var(--text)]">Perfis salvos</h3>
          {/* A lista aqui é a mesma `users` do TopBar (fonte única): nunca
              filtrar o perfil padrão — o Pabim tem que aparecer sempre. */}
          {users.length === 0 ? (
            <p className="text-sm text-[var(--dim)]">Nenhum perfil salvo ainda.</p>
          ) : (
            <ul className="space-y-2">
              {users.map((u) => (
              <li
                key={u.id}
                className="flex items-center gap-3 rounded-xl bg-[var(--surface-2)] px-3 py-2.5"
              >
                <button
                  type="button"
                  onClick={() => onSwitch(u.id)}
                  aria-pressed={u.id === activeUserId}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-extrabold text-[var(--text)]">
                    {u.name}
                    {u.id === activeUserId && (
                      <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[var(--on-accent)]">
                        ativo
                      </span>
                    )}
                  </span>
                  <span className="block truncate font-mono text-xs text-[var(--dim)]">
                    {u.steamId}
                    {u.apiKey ? " · com chave" : ""}
                  </span>
                </button>
                {users.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onRemove(u.id)}
                    aria-label={`Remover ${u.name}`}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]"
                  >
                    <Icon path={ICONS.x} className="h-4 w-4" />
                  </button>
                )}
              </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm text-[var(--dim)]">
            Trocar de perfil recarrega o monitor, o Deadlock e as conquistas com os dados do
            novo perfil. Cada chave fica só no navegador de quem adicionou o perfil.
          </p>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-extrabold text-[var(--text)]">Adicionar perfil</h3>
          <AddProfileForm users={users} onAdded={onAdded} setNotice={setNotice} />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Top bar — always visible: wordmark + user switcher + profiles button.
// It must render on every screen (loading, key needed, error), not just
// on the dashboard, or friends can't switch profiles before connecting.
// ---------------------------------------------------------------------------

function TopBar({
  users,
  activeUserId,
  onSelectUser,
  onOpenProfiles,
  authUser,
  onLogout,
  onOpenAdmin,
}: {
  users: SteamUser[];
  activeUserId: string;
  onSelectUser: (id: string) => void;
  onOpenProfiles: () => void;
  authUser: PublicUser | null;
  onLogout: () => void;
  onOpenAdmin: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"
        aria-hidden="true"
      >
        <SteamMark className="h-5 w-5" />
      </span>
      <p className="hidden shrink-0 font-mono text-sm font-black uppercase tracking-[0.2em] text-[var(--accent)] min-[400px]:block">
        Monitor Steam
      </p>
      <label htmlFor="active-user" className="sr-only">
        Perfil Steam ativo
      </label>
      <select
        id="active-user"
        value={activeUserId}
        onChange={(e) => onSelectUser(e.target.value)}
        aria-label="Perfil Steam ativo"
        className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]"
      >
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name} · {u.steamId}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={onOpenProfiles}
        className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
      >
        Perfis
        <Icon path={ICONS.chevronDown} className="h-4 w-4 text-[var(--dim)]" />
      </button>
      {authUser?.role === "admin" && (
        <button
          type="button"
          onClick={onOpenAdmin}
          className="shrink-0 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
        >
          Usuários
        </button>
      )}
      {authUser && (
        <button
          type="button"
          onClick={onLogout}
          title={`Sair da conta ${authUser.email}`}
          className="shrink-0 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
        >
          Sair
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page shell — full-bleed page (no outer container): every screen sits
// directly on the page background, with a subtle fixed Steam watermark
// behind it. The watermark uses the theme text color at very low opacity,
// so it reads as a dark mark in the light theme and a light mark in dark.
// ---------------------------------------------------------------------------

function SteamWatermark() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      <SteamMark className="absolute -right-24 -top-24 h-[420px] w-[420px] text-[var(--text)] opacity-[0.05]" />
      <SteamMark className="absolute -bottom-32 -left-32 h-[480px] w-[480px] text-[var(--text)] opacity-[0.04]" />
    </div>
  );
}

function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-[var(--bg)]">
      <SteamWatermark />
      <main
        className={`relative mx-auto w-full px-4 pt-4 sm:px-6 ${
          wide ? "max-w-5xl pb-24" : "max-w-xl pb-10"
        }`}
      >
        {children}
      </main>
    </div>
  );
}

/** Password form shown when the dashboard needs a Steam API key. */
function ApiKeyForm({
  onSaved,
}: {
  onSaved: (apiKey: string) => void;
}) {
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!apiKey.trim()) {
      setError("Cola sua chave da API da Steam.");
      return;
    }
    setError("");
    onSaved(apiKey.trim());
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="profile-key" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
          Chave da API da Steam
        </label>
        <input
          id="profile-key"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="Cola a chave aqui"
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 font-mono text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Cria grátis em{" "}
          <a
            href="https://steamcommunity.com/dev/apikey"
            target="_blank"
            rel="noreferrer"
            className="font-bold text-[var(--accent)] underline"
          >
            steamcommunity.com/dev/apikey
          </a>{" "}
          logado na sua conta. A chave fica salva só no seu navegador, junto com este perfil.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-[var(--red)]/15 px-4 py-3 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110"
      >
        Salvar chave e conectar
      </button>
    </form>
  );
}

/**
 * Shown when the Steam dashboard can't load for lack of (or an invalid)
 * API key. The Deadlock stats below need no Steam key, so they keep
 * working on this screen.
 */
function KeyNeededScreen({
  user,
  error,
  onKeySaved,
  onRetry,
  onOpenCompare,
  setNotice,
  topBar,
}: {
  user: SteamUser;
  error: Error;
  onKeySaved: (apiKey: string) => void;
  onRetry: () => void;
  onOpenCompare: () => void;
  setNotice: (text: string) => void;
  topBar: ReactNode;
}) {
  const deadlock = useDeadlockStats(true, user.steamId);
  const invalid = error instanceof ApiError && error.code === "invalid_api_key";
  return (
    <Shell>
      {topBar}
        <h1 className="mt-6 text-2xl font-black leading-tight text-[var(--text)]">
          {invalid ? "Chave da Steam inválida" : "Falta a chave da API da Steam"}
        </h1>
        <p className="mt-2 text-[var(--dim)]">
          {invalid
            ? `A chave salva pro perfil ${user.name} não foi aceita pela Steam. Cola uma chave válida abaixo pra conectar de novo.`
            : "O servidor não tem chave da Steam configurada, então cada perfil precisa da sua. Cola a chave do perfil abaixo pra conectar."}
        </p>
        <div className="mt-5 rounded-3xl bg-[var(--surface)] p-5">
          <ApiKeyForm onSaved={onKeySaved} />
        </div>
        <p className="mt-4 text-sm text-[var(--dim)]">
          Depois de conectar a chave, aparecem as abas Monitor, Card, Biblioteca e
          Conquistas — o card precisa dos jogos e das horas da Steam pra ser gerado.
          Comparar perfis já funciona com os stats de Deadlock, e o glossário de
          Deadlock fica na aba Deadlock, dentro do app.
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 w-full rounded-xl bg-[var(--surface)] px-5 py-3 font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
        >
          Tentar de novo
        </button>
        <button
          type="button"
          onClick={onOpenCompare}
          className="mt-2 w-full rounded-xl bg-[var(--accent)] px-5 py-3 font-extrabold text-[var(--on-accent)] hover:brightness-110"
        >
          Comparar perfis
        </button>
        <section aria-label="Stats do Deadlock" className="mt-6 rounded-3xl bg-[var(--surface)] p-5">
          <h2 className="mb-1 font-extrabold text-[var(--text)]">
            Deadlock de {user.name} — sem chave, funciona
          </h2>
          <p className="mb-3 text-sm text-[var(--dim)]">
            Os stats do Deadlock vêm da API comunitária e não precisam da chave da Steam.
          </p>
          <DeadlockSection
            stats={deadlock.data}
            pending={deadlock.isPending}
            setNotice={setNotice}
          />
        </section>
    </Shell>
  );
}

// ---------------------------------------------------------------------------
// App shell
// ---------------------------------------------------------------------------

export function App() {
  const queryClient = useQueryClient();
  const [users, setUsers] = useState<SteamUser[]>([DEFAULT_USER]);
  const [activeUserId, setActiveUserId] = useState<string>(DEFAULT_USER.id);
  const activeUser = users.find((u) => u.id === activeUserId) ?? users[0] ?? DEFAULT_USER;
  const [tab, setTab] = useState<Tab>("monitor");
  const [compareOpen, setCompareOpen] = useState(false);
  const [selectedAppid, setSelectedAppid] = useState<number | null>(null);
  const [detailAppid, setDetailAppid] = useState<number | null>(null);
  const [profilesOpen, setProfilesOpen] = useState(false);
  // Portão de login (Frente 2 — docs/AUTH-ARCHITECTURE.md, seções 5–6).
  type AuthStatus = "loading" | "authed" | "unauth" | "pending" | "rejected" | "not-configured";
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [authView, setAuthView] = useState<"login" | "register" | "registered">("login");
  const [registeredUser, setRegisteredUser] = useState<PublicUser | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [snapshots, setSnapshots] = useState<DashboardSnapshot[]>(() =>
    loadDailySnapshots(activeUser.steamId),
  );
  // Switching user resets the game selection (another library) and loads
  // that user's own daily history.
  useEffect(() => {
    setSelectedAppid(null);
    setDetailAppid(null);
    setSnapshots(loadDailySnapshots(activeUser.steamId));
  }, [activeUser.id, activeUser.steamId]);

  const dashboardQuery = useQuery({
    queryKey: ["dashboard", activeUser.steamId],
    queryFn: () => getDashboard({ steamId: activeUser.steamId, apiKey: activeUser.apiKey }),
    // Sem login não há o que buscar: /api/steam agora exige sessão.
    enabled: authStatus === "authed",
    // Poll only once the dashboard loads: with no key the query errors,
    // and React Query resets an empty query to 'pending' on every
    // background refetch — which used to flash the full-screen loading
    // view every 60s. Same for refetch on window focus.
    refetchInterval: (data) => (data ? 60 * 1000 : false),
    refetchOnWindowFocus: false,
  });

  // The loading view only shows before the first settle: a background
  // refetch must never bring it back (see the refetchInterval note).
  const [dashboardSettled, setDashboardSettled] = useState(false);
  // During a refetch with no data yet the error is cleared; reuse the
  // last settled error so the screen never flashes to the wrong one.
  const lastDashboardErrorRef = useRef<Error | null>(null);
  useEffect(() => {
    if (dashboardQuery.isSuccess || dashboardQuery.isError) setDashboardSettled(true);
  }, [dashboardQuery.isSuccess, dashboardQuery.isError]);
  useEffect(() => {
    if (dashboardQuery.error) lastDashboardErrorRef.current = dashboardQuery.error;
  }, [dashboardQuery.error]);

  const topBar = (
    <TopBar
      users={users}
      activeUserId={activeUser.id}
      onSelectUser={setActiveUserId}
      onOpenProfiles={() => setProfilesOpen(true)}
      authUser={authUser}
      onLogout={() => void handleLogout()}
      onOpenAdmin={() => setAdminOpen(true)}
    />
  );

  // Daily history lives in localStorage (the server keeps none): record
  // today's snapshot on every successful dashboard load, and keep the
  // active user's display name in sync with the Steam profile.
  useEffect(() => {
    const d = dashboardQuery.data;
    if (!d?.profile) return;
    const personaName = d.profile.personaName;
    if (personaName && personaName !== activeUser.name) {
      setUsers((prev) =>
        prev.map((u) => (u.id === activeUser.id ? { ...u, name: personaName } : u)),
      );
    }
    if (!d.isPrivate) setSnapshots(recordDailySnapshot(d));
    // Only the fresh dashboard data should retrigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardQuery.data]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  // --- Portão de login (Frente 2 — docs/AUTH-ARCHITECTURE.md, seções 5–6):
  // nada do app renderiza antes de `me` com sucesso. ----------------------
  /** Última lista que o servidor confirmou (ver o efeito de sync abaixo). */
  const syncedRef = useRef("");

  function openAccount(me: AuthMeResponse, sessionWasOpen: boolean) {
    const legacy = claimLegacyProfiles(me, sessionWasOpen);
    const seed: SteamUser = me.user.steamId
      ? { id: `steam-${me.user.steamId}`, name: me.user.name, steamId: me.user.steamId }
      : DEFAULT_USER;
    const merged = mergeProfiles(me, legacy ?? loadProfiles(me.user.id), seed);
    if (legacy) {
      saveProfiles(me.user.id, { ...merged, dirty: true });
      clearLegacyProfiles();
    }
    syncedRef.current = syncPayloadKey(me.profiles, me.activeId);
    setSessionAccount(me.user.id);
    setUsers(merged.users);
    setActiveUserId(merged.activeId);
    setAuthUser(me.user);
    setAuthStatus("authed");
  }

  /** Busca `me`, faz o merge dos perfis e marca o usuário como logado.
   *  Devolve false quando não há sessão válida (e ajusta a tela). */
  async function refreshMe(sessionWasOpen: boolean): Promise<boolean> {
    try {
      openAccount(await authMe(), sessionWasOpen);
      return true;
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 401) {
          setAuthStatus("unauth");
          return false;
        }
        if (e.status === 403 && e.code === "account_pending") {
          setAuthStatus("pending");
          return false;
        }
        if (e.status === 403 && e.code === "account_rejected") {
          setAuthStatus("rejected");
          return false;
        }
        if (e.status === 503 && e.code === "auth_not_configured") {
          setAuthStatus("not-configured");
          return false;
        }
      }
      setNotice("Não consegui verificar o login agora — tenta recarregar a página.");
      setAuthStatus("unauth");
      return false;
    }
  }

  // Boot: quem está logado? (só uma vez; o login chama refreshMe() de novo)
  const bootDoneRef = useRef(false);
  useEffect(() => {
    if (bootDoneRef.current) return;
    bootDoneRef.current = true;
    void refreshMe(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Espelha os perfis locais no servidor quando logado (doc, seção 5):
  // roda depois do merge inicial e a cada mudança de perfil
  // (adicionar/remover/renomear/trocar o ativo). Falha aberta: se o sync
  // falhar, o app continua com o cache local e avisa discretamente.
  const syncWarnedRef = useRef(false);
  const accountId = authUser?.id ?? null;
  useEffect(() => {
    if (authStatus !== "authed" || !accountId) return;
    const refs = users.map(({ id, name, steamId }) => ({ id, name, steamId }));
    const payload = syncPayloadKey(refs, activeUserId);
    if (payload === syncedRef.current) {
      saveProfiles(accountId, { users, activeId: activeUserId, dirty: false });
      return;
    }
    let current = true;
    saveProfiles(accountId, { users, activeId: activeUserId, dirty: true });
    authSyncProfiles(refs, activeUserId).then(() => {
      if (!current) return; // já houve outra mudança, ou a pessoa saiu
      syncedRef.current = payload;
      saveProfiles(accountId, { users, activeId: activeUserId, dirty: false });
    }).catch(() => {
      if (!current) return;
      if (!syncWarnedRef.current) {
        syncWarnedRef.current = true;
        setNotice("Não consegui sincronizar os perfis com o servidor — eles continuam salvos neste navegador.");
      }
    });
    return () => {
      current = false;
    };
  }, [authStatus, accountId, users, activeUserId]);

  // O cookie de sessão vale para todas as abas: se outra aba trocou de conta
  // ou saiu, esta não pode continuar mostrando (nem sincronizando) a antiga.
  useEffect(() => {
    if (!accountId) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_ACCOUNT_KEY && e.newValue !== accountId) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [accountId]);

  async function handleLogout() {
    await authLogout().catch(() => undefined);
    if (accountId) forgetProfiles(accountId);
    setSessionAccount(null);
    queryClient.clear();
    setUsers([DEFAULT_USER]);
    setActiveUserId(DEFAULT_USER.id);
    setTab("monitor");
    setProfilesOpen(false);
    setAuthUser(null);
    setAdminOpen(false);
    setCompareOpen(false);
    setAuthView("login");
    setAuthStatus("unauth");
  }

  const refresh = useMutation({
    mutationFn: () =>
      refreshSteam({ steamId: activeUser.steamId, apiKey: activeUser.apiKey }),
    onError: () => setNotice("Não consegui atualizar agora — tenta de novo em instantes."),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["dashboard", activeUser.steamId] }),
  });

  function addUser(user: SteamUser) {
    if (users.length >= MAX_PROFILES && !users.some((u) => u.steamId === user.steamId)) {
      setNotice(`O limite é de ${MAX_PROFILES} perfis — remove um para adicionar outro.`);
      return;
    }
    setUsers((prev) => {
      const exists = prev.some((u) => u.steamId === user.steamId);
      return exists
        ? prev.map((u) => (u.steamId === user.steamId ? user : u))
        : [...prev, user];
    });
    setActiveUserId(user.id);
    setProfilesOpen(false);
  }

  function removeUser(id: string) {
    if (users.length <= 1) {
      setNotice("Mantém pelo menos um perfil na lista.");
      return;
    }
    const remaining = users.filter((u) => u.id !== id);
    setUsers(remaining);
    if (id === activeUserId && remaining[0]) setActiveUserId(remaining[0].id);
    setNotice("Perfil removido da lista.");
  }

  function saveApiKey(apiKey: string) {
    setUsers((prev) =>
      prev.map((u) => (u.id === activeUser.id ? { ...u, apiKey } : u)),
    );
    void queryClient.invalidateQueries({ queryKey: ["dashboard", activeUser.steamId] });
  }

  // The server returns snapshots: [] — the history comes from
  // localStorage (see recordDailySnapshot in ./api).
  const dashboard = dashboardQuery.data
    ? {
        ...dashboardQuery.data,
        snapshots,
        daily: snapshots,
      }
    : undefined;

  const toast = notice ? (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-2xl bg-[#101c2c] px-4 py-3.5 pb-safe text-sm font-semibold text-white shadow-2xl"
    >
      {notice}
    </div>
  ) : null;

  // --- Portão de login: nada do app (nem o glossário) renderiza antes
  // de `me` com sucesso. ---------------------------------------------------
  if (authStatus === "loading") {
    return (
      <Shell>
        <p className="mt-16 text-center text-[var(--dim)]">Verificando o login…</p>
      </Shell>
    );
  }

  if (authStatus === "not-configured") {
    return <NotConfiguredScreen />;
  }

  if (authStatus === "pending") {
    return <PendingScreen onBackToLogin={() => setAuthStatus("unauth")} />;
  }

  if (authStatus === "rejected") {
    return <RejectedScreen onBackToLogin={() => setAuthStatus("unauth")} />;
  }

  if (authStatus === "unauth") {
    if (authView === "register") {
      return (
        <RegisterScreen
          onRegistered={(user) => {
            setRegisteredUser(user);
            setAuthView("registered");
          }}
          onNotConfigured={() => setAuthStatus("not-configured")}
          onShowLogin={() => setAuthView("login")}
        />
      );
    }
    if (authView === "registered" && registeredUser) {
      return (
        <RegisteredScreen user={registeredUser} onGoToLogin={() => setAuthView("login")} />
      );
    }
    return (
      <LoginScreen
        onAuthed={() => void refreshMe(false)}
        onPending={() => setAuthStatus("pending")}
        onRejected={() => setAuthStatus("rejected")}
        onNotConfigured={() => setAuthStatus("not-configured")}
        onShowRegister={() => setAuthView("register")}
      />
    );
  }

  // Daqui para baixo, authStatus === "authed" e authUser !== null.
  if (adminOpen && authUser) {
    return (
      <>
        <Shell wide>
          {topBar}
          <AdminPanel
            me={authUser}
            onClose={() => setAdminOpen(false)}
            setNotice={setNotice}
          />
        </Shell>
        {profilesOpen && (
          <ProfilesModal
            users={users}
            activeUserId={activeUser.id}
            onSwitch={(id) => setActiveUserId(id)}
            onRemove={removeUser}
            onAdded={addUser}
            onClose={() => setProfilesOpen(false)}
            setNotice={setNotice}
          />
        )}
        {toast}
      </>
    );
  }

  if (compareOpen) {
    return (
      <>
        <Shell wide>
          {topBar}
          <CompareView
            users={users}
            activeUser={activeUser}
            onOpenProfiles={() => setProfilesOpen(true)}
            onClose={() => setCompareOpen(false)}
            setNotice={setNotice}
          />
        </Shell>
        {profilesOpen && (
          <ProfilesModal
            users={users}
            activeUserId={activeUser.id}
            onSwitch={(id) => setActiveUserId(id)}
            onRemove={removeUser}
            onAdded={addUser}
            onClose={() => setProfilesOpen(false)}
            setNotice={setNotice}
          />
        )}
        {toast}
      </>
    );
  }

  if (dashboardQuery.isPending && !dashboardSettled) {
    return (
      <>
        <Shell>
          {topBar}
          <p className="mt-16 text-center text-[var(--dim)]">
            Carregando o perfil de {activeUser.name}…
          </p>
        </Shell>
        {toast}
      </>
    );
  }

  if (!dashboard) {
    const err = dashboardQuery.error ?? lastDashboardErrorRef.current;
    if (
      err instanceof ApiError &&
      (err.code === "missing_api_key" || err.code === "invalid_api_key")
    ) {
      return (
        <>
          <KeyNeededScreen
            user={activeUser}
            error={err}
            onKeySaved={saveApiKey}
            onRetry={() => void dashboardQuery.refetch()}
            onOpenCompare={() => setCompareOpen(true)}
            setNotice={setNotice}
            topBar={topBar}
          />
          {profilesOpen && (
            <ProfilesModal
              users={users}
              activeUserId={activeUser.id}
              onSwitch={(id) => setActiveUserId(id)}
              onRemove={removeUser}
              onAdded={addUser}
              onClose={() => setProfilesOpen(false)}
              setNotice={setNotice}
            />
          )}
          {toast}
        </>
      );
    }
    return (
      <>
        <Shell>
          {topBar}
          <h1 className="mt-16 text-center text-xl font-extrabold text-[var(--text)]">
            Não consegui carregar o monitor
          </h1>
          <p className="mt-2 text-center text-[var(--dim)]">
            {err instanceof Error ? err.message : "Algo falhou ao abrir o app."}
          </p>
          <button
            type="button"
            onClick={() => void dashboardQuery.refetch()}
            className="mx-auto mt-5 block rounded-xl bg-[var(--accent)] px-5 py-3 font-extrabold text-[var(--on-accent)] hover:brightness-110"
          >
            Tentar de novo
          </button>
        </Shell>
        {toast}
      </>
    );
  }

  if (!dashboard.profile) {
    return (
      <>
        <Shell>
          {topBar}
          <h1 className="mt-16 text-center text-xl font-extrabold text-[var(--text)]">
            Não consegui ler este perfil
          </h1>
          <p className="mt-2 text-center text-[var(--dim)]">
            A Steam não devolveu os dados do perfil {activeUser.name} ({activeUser.steamId}).
            Confere o perfil ou tenta outro.
          </p>
          <button
            type="button"
            onClick={() => setProfilesOpen(true)}
            className="mx-auto mt-5 block rounded-xl bg-[var(--accent)] px-5 py-3 font-extrabold text-[var(--on-accent)] hover:brightness-110"
          >
            Trocar de perfil
          </button>
        </Shell>
        {profilesOpen && (
          <ProfilesModal
            users={users}
            activeUserId={activeUser.id}
            onSwitch={(id) => setActiveUserId(id)}
            onRemove={removeUser}
            onAdded={addUser}
            onClose={() => setProfilesOpen(false)}
            setNotice={setNotice}
          />
        )}
        {toast}
      </>
    );
  }

  const profile = dashboard.profile;
  const selectedGame =
    dashboard.games.find((g) => g.appid === selectedAppid) ?? featuredGame(dashboard);
  const detailGame = dashboard.games.find((g) => g.appid === detailAppid) ?? null;

  function generateCard(game: Game) {
    setSelectedAppid(game.appid);
    setDetailAppid(null);
    setTab("card");
    window.scrollTo({ top: 0 });
  }

  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "monitor", label: "Monitor", icon: ICONS.chart },
    { id: "card", label: "Card", icon: ICONS.card },
    { id: "biblioteca", label: "Biblioteca", icon: ICONS.book },
    { id: "conquistas", label: "Conquistas", icon: ICONS.trophy },
  ];

  return (
    <>
      <Shell wide>
        {topBar}
        {/* Profile header */}
        <header className="mt-4 flex items-center gap-3">
          {profile.avatarUrl ? (
            <img
              src={profile.avatarUrl}
              alt={`Avatar de ${profile.personaName}`}
              className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-2 ring-[var(--accent)]"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[var(--surface-2)] font-mono text-2xl font-bold text-[var(--dim)]">
              {profile.personaName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-black leading-tight tracking-tight text-[var(--text)]">
              {profile.personaName}
            </h1>
            {(profile.country || profile.timeCreated) && (
              <p className="mt-0.5 text-sm font-semibold text-[var(--dim)]">
                {[
                  profile.country,
                  profile.timeCreated ? `conta desde ${formatDate(profile.timeCreated)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            aria-label="Atualizar dados da Steam"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-60"
          >
            <span className={refresh.isPending ? "animate-spin" : ""}>
              <Icon path={ICONS.refresh} />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setProfilesOpen(true)}
            aria-label="Perfis Steam"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]"
          >
            <Icon path={ICONS.gear} />
          </button>
        </header>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="font-mono text-xs text-[var(--dim)]">
            {refresh.isPending || dashboardQuery.isFetching
              ? "Atualizando com a Steam…"
              : dashboard.status.asOf
                ? `Atualizado ${formatClock(dashboard.status.asOf)}`
                : ""}
            {dashboard.status.error ? ` · ${dashboard.status.error}` : ""}
          </p>
          {profile.profileUrl && (
            <a
              href={profile.profileUrl}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs font-bold text-[var(--accent)] underline"
            >
              ver perfil na Steam
            </a>
          )}
        </div>

        {dashboard.isPrivate && (
          <p
            role="alert"
            className="mt-3 rounded-2xl bg-[var(--amber)]/15 px-4 py-3 text-sm font-semibold text-[var(--amber)]"
          >
            Perfil ou biblioteca não públicos — a Steam não liberou os jogos e as horas deste
            perfil. Deixa o perfil e os &ldquo;Detalhes do jogo&rdquo; públicos nas
            configurações de privacidade da Steam.
          </p>
        )}

        {/* Tabs — 6 items: the 4 content tabs, Comparar (opens its own
            full-screen view, not a tab) and Deadlock last. Deadlock sits
            after Comparar so the established order never moves, and it
            stays easy to find as the final item of the bar; the labels
            are short enough that 6 columns still fit on mobile. */}
        <nav aria-label="Seções do monitor" className="mt-5 grid grid-cols-6 gap-1 rounded-[20px] bg-[var(--surface)] p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2.5 text-[11px] font-extrabold leading-tight sm:flex-row sm:gap-1.5 sm:px-3 sm:py-3 sm:text-sm ${
                tab === t.id
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
              }`}
            >
              <Icon path={t.icon} className="h-4 w-4 shrink-0" />
              <span className="max-w-full truncate">{t.label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            className="flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2.5 text-[11px] font-extrabold leading-tight text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] sm:flex-row sm:gap-1.5 sm:px-3 sm:py-3 sm:text-sm"
          >
            <Icon path={ICONS.scale} className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate">Comparar</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("deadlock")}
            aria-pressed={tab === "deadlock"}
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2.5 text-[11px] font-extrabold leading-tight sm:flex-row sm:gap-1.5 sm:px-3 sm:py-3 sm:text-sm ${
              tab === "deadlock"
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
            }`}
          >
            <Icon path={ICONS.gamepad} className="h-4 w-4 shrink-0" />
            <span className="max-w-full truncate">Deadlock</span>
          </button>
        </nav>

        <div className="mt-6">
          {tab === "monitor" && (
            <MonitorTab
              dashboard={dashboard}
              onGenerateCard={generateCard}
              onOpenGame={(g) => setDetailAppid(g.appid)}
            />
          )}
          {tab === "card" &&
            (selectedGame ? (
              <CardTab
                dashboard={dashboard}
                game={selectedGame}
                onSelectGame={setSelectedAppid}
                setNotice={setNotice}
                steamId={activeUser.steamId}
                apiKey={activeUser.apiKey}
              />
            ) : (
              <p className="rounded-[20px] bg-[var(--surface)] px-4 py-8 text-center text-[var(--dim)]">
                Nenhum jogo na biblioteca pra gerar card ainda.
              </p>
            ))}
          {tab === "biblioteca" && (
            <LibraryTab
              dashboard={dashboard}
              onOpenGame={(g) => setDetailAppid(g.appid)}
            />
          )}
          {tab === "conquistas" && (
            <>
              <AchievementHub
                dashboard={dashboard}
                steamId={activeUser.steamId}
                apiKey={activeUser.apiKey}
                setNotice={setNotice}
              />
              <AchievementsCompare
                users={users}
                activeUser={activeUser}
                onOpenProfiles={() => setProfilesOpen(true)}
                setNotice={setNotice}
              />
            </>
          )}
          {tab === "deadlock" && <DeadlockGlossary />}
        </div>
      </Shell>

      {detailGame && (
        <GameDetail
          game={detailGame}
          dashboard={dashboard}
          onClose={() => setDetailAppid(null)}
          onGenerateCard={generateCard}
          setNotice={setNotice}
          steamId={activeUser.steamId}
          apiKey={activeUser.apiKey}
        />
      )}
      {profilesOpen && (
        <ProfilesModal
          users={users}
          activeUserId={activeUser.id}
          onSwitch={(id) => setActiveUserId(id)}
          onRemove={removeUser}
          onAdded={addUser}
          onClose={() => setProfilesOpen(false)}
          setNotice={setNotice}
        />
      )}
      {toast}
    </>
  );
}
