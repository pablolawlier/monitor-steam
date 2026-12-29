import { Component, lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  SIGNED_OUT_EVENT,
  dropOldCaches,
  getDashboard,
  loadDailySnapshots,
  recordDailySnapshot,
  refreshSteam,
  resolveProfile,
  type DashboardSnapshot,
} from "./api";
import {
  authDeleteSteamKey,
  authLogout,
  authMe,
  authSaveSteamKey,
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
  ResetScreen,
} from "./AuthViews";
import { featuredGame, formatDate, type Dashboard, type Game } from "./format";
import { MonitorTab } from "./MonitorTab";
import { Link, navigate, setParams, useRoute } from "./router";
import { formatClock, Icon, ICONS, Modal, Toast } from "./ui";

// Cada área baixa o próprio código só quando é aberta.
const CardTab = lazy(() => import("./CardLibraryTabs").then((m) => ({ default: m.CardTab })));
const LibraryTab = lazy(() => import("./CardLibraryTabs").then((m) => ({ default: m.LibraryTab })));
const GameDetail = lazy(() => import("./CardLibraryTabs").then((m) => ({ default: m.GameDetail })));
const CompareView = lazy(() => import("./CompareView").then((m) => ({ default: m.CompareView })));
const AchievementHub = lazy(() => import("./AchievementHub").then((m) => ({ default: m.AchievementHub })));
const AchievementsCompare = lazy(() => import("./AchievementsCompare").then((m) => ({ default: m.AchievementsCompare })));
const DeadlockHub = lazy(() => import("./deadlock/DeadlockHub"));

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
    "w-full field rounded-xl px-4 py-3 text-base text-[var(--text)]";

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
          spellCheck={false}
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
          className={`${inputClass}`}
        />
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Só precisa se o servidor não tiver chave configurada — e só vale pra
          resolver nome personalizado (/id/…). Cria grátis em{" "}
          <a
            href="https://steamcommunity.com/dev/apikey"
            target="_blank"
            rel="noreferrer"
            className="link"
          >
            steamcommunity.com/dev/apikey
          </a>{" "}
          logado na sua conta. A chave fica guardada na sua conta e vale em
          qualquer aparelho — e uma cópia fica também neste navegador.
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
        className="w-full paper px-4 py-3.5 text-base font-extrabold disabled:opacity-60"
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
  onDeleteStoredKey,
  onClose,
  setNotice,
}: {
  users: SteamUser[];
  activeUserId: string;
  onSwitch: (id: string) => void;
  onRemove: (id: string) => void;
  onAdded: (user: SteamUser) => void;
  onDeleteStoredKey: (user: SteamUser) => void;
  onClose: () => void;
  setNotice: (text: string) => void;
}) {
  return (
    <Modal title="Gerenciar perfis" onClose={onClose}>
      <div className="space-y-6 pt-4">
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
                      <span className="ml-2 rounded-lg bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-[var(--on-accent)]">
                        ativo
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-[var(--dim)]">
                    {u.steamId}
                    {u.apiKey || u.hasStoredKey ? " · com chave" : ""}
                  </span>
                </button>
                {u.hasStoredKey && (
                  <button
                    type="button"
                    onClick={() => onDeleteStoredKey(u)}
                    title="Esquecer a chave guardada na conta (a cópia deste navegador, se houver, continua)"
                    className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold text-[var(--dim)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                  >
                    Esquecer chave
                  </button>
                )}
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
            novo perfil. A chave fica guardada na conta e vale em qualquer aparelho;
            a cópia no navegador continua valendo também.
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

const railButton =
  "flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl px-2 text-sm font-bold text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] lg:h-10 lg:justify-start";

const NAV = [
  { to: "/", label: "Monitor", short: "Monitor", icon: ICONS.chart },
  { to: "/card", label: "Card", short: "Card", icon: ICONS.card },
  { to: "/biblioteca", label: "Biblioteca", short: "Jogos", icon: ICONS.book },
  { to: "/conquistas", label: "Conquistas", short: "Troféus", icon: ICONS.trophy },
  { to: "/comparar", label: "Comparar", short: "Comparar", icon: ICONS.scale },
  { to: "/deadlock", label: "Deadlock", short: "Deadlock", icon: ICONS.gamepad },
];

const DEADLOCK_NAV = [
  { to: "/deadlock", label: "Meu jogo", area: "" },
  { to: "/deadlock/herois", label: "Heróis", area: "herois" },
  { to: "/deadlock/meta", label: "Meta", area: "meta" },
  { to: "/deadlock/mapa", label: "Mapa", area: "mapa" },
  { to: "/deadlock/novidades", label: "Novidades", area: "novidades" },
  { to: "/deadlock/lore", label: "Lore", area: "lore" },
];

/** Coluna à esquerda em telas grandes; no celular, linha no topo e a
 *  navegação embaixo. É o mesmo HTML nos dois casos. */
function Rail({
  parts,
  users,
  activeUserId,
  onSelectUser,
  onOpenProfiles,
  authUser,
  onLogout,
}: {
  parts: string[];
  users: SteamUser[];
  activeUserId: string;
  onSelectUser: (id: string) => void;
  onOpenProfiles: () => void;
  authUser: PublicUser | null;
  onLogout: () => void;
}) {
  const [page = "", area = ""] = parts;
  return (
    <div className="rail flex items-center gap-1 px-4 pt-3 sm:px-8 lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:items-stretch lg:gap-0 lg:isolate lg:overflow-y-auto lg:border-r lg:border-[var(--border)] lg:px-4 lg:py-6">
      <p translate="no" className="hidden px-2 font-[family-name:var(--display)] text-2xl font-bold leading-[0.9] text-[var(--text)] sm:block lg:mb-7 lg:text-[2.375rem]">
        Monitor <br className="hidden lg:block" />
        Steam
      </p>
      <nav
        aria-label="Seções"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-[var(--border)] bg-[var(--surface)] px-1 pt-1 pb-safe lg:static lg:flex lg:flex-col lg:border-0 lg:bg-transparent lg:p-0"
      >
        {NAV.map((item) => {
          const active = item.to === `/${page}`;
          return (
            <div key={item.to} className="min-w-0">
              <Link
                to={item.to}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-13 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold leading-tight lg:min-h-10 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-base ${
                  active
                    ? item.to === "/deadlock" ? "text-[var(--accent)]" : "text-[var(--accent)] lg:lit"
                    : "text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                }`}
              >
                <Icon path={item.icon} className="h-5 w-5 shrink-0" />
                <span className="lg:hidden">{item.short}</span>
                <span className="hidden lg:inline">{item.label}</span>
              </Link>
              {item.to === "/deadlock" && (
                <ul className="hidden lg:block">
                  {DEADLOCK_NAV.map((sub) => {
                    const on = active && sub.area === area;
                    return (
                      <li key={sub.to}>
                        <Link
                          to={sub.to}
                          aria-current={on ? "true" : undefined}
                          className={`flex min-h-9 items-center rounded-xl pl-11 text-sm font-semibold ${
                            on
                              ? "lit"
                              : "text-[var(--dim)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                          }`}
                        >
                          {sub.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
      <select
        value={activeUserId}
        onChange={(e) => onSelectUser(e.target.value)}
        aria-label="Perfil Steam ativo"
        className="h-11 min-w-0 flex-1 field rounded-xl px-3 text-sm font-bold text-[var(--text)] sm:ml-auto sm:max-w-72 lg:mb-2 lg:ml-0 lg:mt-auto lg:max-w-none lg:flex-none"
      >
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.name}
          </option>
        ))}
      </select>
      <button type="button" onClick={onOpenProfiles} aria-label="Perfis" className={railButton}>
        <Icon path={ICONS.users} />
        <span className="hidden lg:inline">Perfis</span>
      </button>
      {authUser?.role === "admin" && (
        <Link to="/usuarios" aria-label="Usuários" className={railButton}>
          <Icon path={ICONS.shield} />
          <span className="hidden lg:inline">Usuários</span>
        </Link>
      )}
      {authUser && (
        <button
          type="button"
          onClick={onLogout}
          title={`Sair da conta ${authUser.email}`}
          aria-label="Sair"
          className={railButton}
        >
          <Icon path={ICONS.logout} />
          <span className="hidden lg:inline">Sair</span>
        </button>
      )}
    </div>
  );
}

function Shell({ children, rail }: { children: ReactNode; rail?: ReactNode }) {
  // O Mapa e a Lore usam a largura toda em tela grande.
  const [section, area] = useRoute().parts;
  const width = section === "deadlock" && (area === "mapa" || area === "lore") ? "max-w-[2400px]" : "max-w-[1240px]";
  return (
    <div className="min-h-dvh lg:flex">
      <a href="#conteudo" className="sr-only z-40 rounded-xl bg-[var(--text)] font-extrabold text-[var(--on-accent)] focus:not-sr-only focus:fixed focus:px-5 focus:py-3 focus:left-4 focus:top-4">
        Pular para o conteúdo
      </a>
      {rail}
      <main id="conteudo" tabIndex={-1} className={`w-full min-w-0 px-4 outline-none sm:px-8 ${rail ? `${width} pb-28 pt-5 lg:px-10 lg:pb-16 lg:pt-8` : "py-10"}`}>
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
          className="w-full field rounded-xl px-4 py-3 text-base text-[var(--text)]"
        />
        <p className="mt-1.5 text-sm text-[var(--dim)]">
          Cria grátis em{" "}
          <a
            href="https://steamcommunity.com/dev/apikey"
            target="_blank"
            rel="noreferrer"
            className="link"
          >
            steamcommunity.com/dev/apikey
          </a>{" "}
          logado na sua conta. A chave fica guardada na sua conta e vale em
          qualquer aparelho — e uma cópia fica também neste navegador.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-[var(--red)]/15 px-4 py-3 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="w-full paper px-4 py-3.5 text-base font-extrabold"
      >
        Salvar chave e conectar
      </button>
    </form>
  );
}

/** Steam pages when there is no (valid) API key. The rest of the app works. */
function KeyNeeded({
  user,
  invalid,
  onKeySaved,
  onRetry,
}: {
  user: SteamUser;
  invalid: boolean;
  onKeySaved: (apiKey: string) => void;
  onRetry: () => void;
}) {
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="title text-[var(--text)]">
        {invalid ? "Chave da Steam inválida" : "Falta a chave da API da Steam"}
      </h1>
      <p className="mt-2 text-[var(--dim)]">
        {invalid
          ? `A chave salva pro perfil ${user.name} não foi aceita pela Steam. Cola uma chave válida abaixo pra conectar de novo.`
          : "Monitor, Card, Biblioteca e Conquistas precisam dela. O servidor não tem uma chave configurada, então cada perfil usa a sua."}
      </p>
      <div className="mt-5 py-3">
        <ApiKeyForm onSaved={onKeySaved} />
      </div>
      <p className="mt-4 text-sm text-[var(--dim)]">
        Sem chave, <Link to="/deadlock" className="link">Deadlock</Link> e{" "}
        <Link to="/comparar" className="link">Comparar</Link> funcionam normalmente.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 w-full rounded-xl bg-[var(--surface)] px-5 py-3 font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
      >
        Tentar de novo
      </button>
    </div>
  );
}

function Centered({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <h1 className="title text-[var(--text)]">{title}</h1>
      <div className="mt-2 text-[var(--dim)]">{children}</div>
    </div>
  );
}

const centeredButton =
  "mt-5 paper px-5 py-3 font-extrabold";

/** Uma tela com erro não derruba a navegação. */
class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Centered title="Esta tela falhou">
        <p>O resto do app continua funcionando.</p>
        <button type="button" onClick={() => location.reload()} className={centeredButton}>
          Recarregar
        </button>
      </Centered>
    );
  }
}

function ProfileHeader({
  dashboard,
  updating,
  onRefresh,
}: {
  dashboard: Dashboard;
  updating: boolean;
  onRefresh: () => void;
}) {
  const profile = dashboard.profile;
  if (!profile) return null;
  return (
    <header className="mb-6">
      <div className="flex items-center gap-3">
        {profile.avatarUrl && (
          <img
            src={profile.avatarUrl}
            alt=""
            className="h-12 w-12 shrink-0 rounded-xl object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate title text-[var(--text)]">
            {profile.personaName}
          </h1>
          <p className="text-sm text-[var(--dim)]">
            {[
              profile.country,
              profile.timeCreated ? `conta desde ${formatDate(profile.timeCreated)}` : null,
            ].filter(Boolean).join(", ")}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={updating}
          aria-label="Atualizar dados da Steam"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)] disabled:opacity-60"
        >
          <span className={updating ? "animate-spin" : ""}>
            <Icon path={ICONS.refresh} />
          </span>
        </button>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-[var(--dim)]">
        <span>
          {updating ? "Atualizando com a Steam…" : dashboard.status.asOf ? `Atualizado ${formatClock(dashboard.status.asOf)}` : ""}
          {dashboard.status.error ? ` · ${dashboard.status.error}` : ""}
        </span>
        {profile.profileUrl && (
          <a href={profile.profileUrl} target="_blank" rel="noreferrer" className="link">
            ver perfil na Steam
          </a>
        )}
      </p>
      {dashboard.isPrivate && (
        <p role="alert" className="mt-3 rounded-2xl bg-[var(--amber)]/15 px-4 py-3 text-sm font-semibold text-[var(--amber)]">
          Perfil ou biblioteca não públicos: a Steam não liberou os jogos e as horas deste
          perfil. Deixa o perfil e os &ldquo;Detalhes do jogo&rdquo; públicos nas
          configurações de privacidade da Steam.
        </p>
      )}
    </header>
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
  const route = useRoute();
  const page = route.parts[0] ?? "";
  const [profilesOpen, setProfilesOpen] = useState(false);
  // Portão de login (Frente 2 — docs/AUTH-ARCHITECTURE.md, seções 5–6).
  type AuthStatus = "loading" | "authed" | "unauth" | "pending" | "rejected" | "not-configured";
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [authView, setAuthView] = useState<"login" | "register" | "registered">("login");
  const [registeredUser, setRegisteredUser] = useState<PublicUser | null>(null);
  const [notice, setNotice] = useState("");
  const [snapshots, setSnapshots] = useState<DashboardSnapshot[]>(() =>
    loadDailySnapshots(activeUser.steamId),
  );
  // Cada perfil tem o próprio histórico diário.
  useEffect(() => {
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
    refetchInterval: (query) => (query.state.data ? 60 * 1000 : false),
    refetchOnWindowFocus: false,
  });

  // Sem dados ainda, um refetch limpa o erro por um instante; guardar o último
  // evita piscar "carregando". Vale só para o perfil em que aconteceu.
  const [lastFailure, setLastFailure] = useState<{ steamId: string; error: Error } | null>(null);
  useEffect(() => {
    if (dashboardQuery.error) setLastFailure({ steamId: activeUser.steamId, error: dashboardQuery.error });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboardQuery.error]);
  const failure =
    dashboardQuery.error ?? (lastFailure?.steamId === activeUser.steamId ? lastFailure.error : null);

  // Record today's snapshot on every successful dashboard load, and keep the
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
    dropOldCaches();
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

  // Sessão encerrada no servidor (senha trocada, conta rejeitada, expirada).
  useEffect(() => {
    const onSignedOut = () => setAuthStatus((s) => (s === "authed" ? "unauth" : s));
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
  }, []);

  async function handleLogout() {
    await authLogout().catch(() => undefined);
    if (accountId) forgetProfiles(accountId);
    setSessionAccount(null);
    queryClient.clear();
    setUsers([DEFAULT_USER]);
    setActiveUserId(DEFAULT_USER.id);
    navigate("/", { replace: true });
    setProfilesOpen(false);
    setAuthUser(null);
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
    // Perfil adicionado com chave: guarda na conta também, para valer
    // em qualquer aparelho. Falha aberta — a cópia do navegador vale.
    if (user.apiKey) {
      void authSaveSteamKey(user.steamId, user.apiKey)
        .then(() => {
          setUsers((prev) =>
            prev.map((u) => (u.steamId === user.steamId ? { ...u, hasStoredKey: true } : u)),
          );
        })
        .catch(() => undefined);
    }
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
    // Guarda na conta também, para valer em qualquer aparelho. Falha
    // aberta: se o servidor não guardar, a cópia do navegador vale e
    // o usuário é avisado discretamente.
    void authSaveSteamKey(activeUser.steamId, apiKey)
      .then(() => {
        setUsers((prev) =>
          prev.map((u) => (u.id === activeUser.id ? { ...u, hasStoredKey: true } : u)),
        );
      })
      .catch(() => {
        setNotice("A chave ficou salva só neste navegador — não consegui guardá-la na sua conta.");
      });
  }

  function deleteStoredKey(user: SteamUser) {
    void authDeleteSteamKey(user.steamId)
      .then(() => {
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, hasStoredKey: false } : u)),
        );
        setNotice(`Chave guardada do perfil ${user.name} removida da conta.`);
      })
      .catch(() => {
        setNotice("Não consegui remover a chave guardada agora — tenta de novo.");
      });
  }

  const dashboard = dashboardQuery.data
    ? { ...dashboardQuery.data, snapshots, daily: snapshots }
    : undefined;

  if (page === "redefinir") {
    return (
      <ResetScreen
        onDone={() => {
          navigate("/", { replace: true });
          setAuthView("login");
          setAuthStatus("unauth");
        }}
      />
    );
  }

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

  // Daqui para baixo, authStatus === "authed".
  const openProfiles = () => setProfilesOpen(true);

  function openGame(game: Game) {
    setParams({ jogo: String(game.appid) }, { replace: false });
  }

  function generateCard(game: Game) {
    navigate(`/card?app=${game.appid}`);
  }

  /** Páginas que dependem da Steam. */
  function steamPage(): ReactNode {
    if (!dashboard) {
      if (!failure) {
        return <p className="py-10 text-center text-[var(--dim)]">Carregando o perfil de {activeUser.name}…</p>;
      }
      if (failure instanceof ApiError && (failure.code === "missing_api_key" || failure.code === "invalid_api_key")) {
        return (
          <KeyNeeded
            user={activeUser}
            invalid={failure.code === "invalid_api_key"}
            onKeySaved={saveApiKey}
            onRetry={() => void dashboardQuery.refetch()}
          />
        );
      }
      return (
        <Centered title="Não consegui carregar o monitor">
          <p>{failure.message}</p>
          <button type="button" onClick={() => void dashboardQuery.refetch()} className={centeredButton}>
            Tentar de novo
          </button>
        </Centered>
      );
    }
    if (!dashboard.profile) {
      return (
        <Centered title="Não consegui ler este perfil">
          <p>
            A Steam não devolveu os dados do perfil {activeUser.name} ({activeUser.steamId}).
            Confere o perfil ou tenta outro.
          </p>
          <button type="button" onClick={openProfiles} className={centeredButton}>
            Trocar de perfil
          </button>
        </Centered>
      );
    }
    const gameById = (id: string | null) => dashboard.games.find((g) => String(g.appid) === id) ?? null;
    const cardGame = gameById(route.params.get("app")) ?? featuredGame(dashboard);
    const detailGame = gameById(route.params.get("jogo"));
    return (
      <>
        <ProfileHeader
          dashboard={dashboard}
          updating={refresh.isPending || dashboardQuery.isFetching}
          onRefresh={() => refresh.mutate()}
        />
        {page === "" ? (
          <MonitorTab dashboard={dashboard} onGenerateCard={generateCard} onOpenGame={openGame} />
        ) : page === "biblioteca" ? (
          <LibraryTab dashboard={dashboard} onOpenGame={openGame} />
        ) : page === "conquistas" ? (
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
              onOpenProfiles={openProfiles}
              setNotice={setNotice}
            />
          </>
        ) : cardGame ? (
          <CardTab
            dashboard={dashboard}
            game={cardGame}
            onSelectGame={(appid) => setParams({ app: String(appid) })}
            setNotice={setNotice}
            steamId={activeUser.steamId}
            apiKey={activeUser.apiKey}
          />
        ) : (
          <p className="rounded-xl bg-[var(--surface)] px-4 py-8 text-center text-[var(--dim)]">
            Nenhum jogo na biblioteca pra gerar card ainda.
          </p>
        )}
        {detailGame && (
          <GameDetail
            game={detailGame}
            dashboard={dashboard}
            onClose={() => setParams({ jogo: null })}
            onGenerateCard={generateCard}
            setNotice={setNotice}
            steamId={activeUser.steamId}
            apiKey={activeUser.apiKey}
          />
        )}
      </>
    );
  }

  const content =
    page === "deadlock" ? (
      <DeadlockHub
        key={activeUser.steamId}
        steamId={activeUser.steamId}
        profile={{
          personaName: dashboard?.profile?.personaName ?? activeUser.name,
          avatarUrl: dashboard?.profile?.avatarUrl ?? null,
        }}
        setNotice={setNotice}
      />
    ) : page === "comparar" ? (
      <CompareView
        users={users}
        activeUser={activeUser}
        onOpenProfiles={openProfiles}
        onClose={() => navigate("/")}
        setNotice={setNotice}
      />
    ) : page === "usuarios" && authUser?.role === "admin" ? (
      <AdminPanel me={authUser} onClose={() => navigate("/")} setNotice={setNotice} />
    ) : ["", "card", "biblioteca", "conquistas"].includes(page) ? (
      steamPage()
    ) : (
      <Centered title="Página não encontrada">
        <Link to="/" className="link">Voltar ao Monitor</Link>
      </Centered>
    );

  return (
    <Shell
      rail={
      <Rail
        parts={route.parts}
        users={users}
        activeUserId={activeUser.id}
        onSelectUser={setActiveUserId}
        onOpenProfiles={openProfiles}
        authUser={authUser}
        onLogout={() => void handleLogout()}
      />
      }
    >
      <ScreenBoundary key={page}>
        <Suspense fallback={<p className="py-10 text-center text-[var(--dim)]">Abrindo…</p>}>{content}</Suspense>
      </ScreenBoundary>
      {profilesOpen && (
        <ProfilesModal
          users={users}
          activeUserId={activeUser.id}
          onSwitch={setActiveUserId}
          onRemove={removeUser}
          onAdded={addUser}
          onDeleteStoredKey={deleteStoredKey}
          onClose={() => setProfilesOpen(false)}
          setNotice={setNotice}
        />
      )}
      {notice && <Toast key={notice} text={notice} />}
    </Shell>
  );
}
