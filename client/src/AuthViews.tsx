// Monitor Steam — telas de login/cadastro e painel do administrador.
//
// Tudo atrás do portão de login (ver docs/AUTH-ARCHITECTURE.md, seção 6):
// o App só renderiza o monitor depois de `authMe` com sucesso; aqui ficam
// a tela de login, o cadastro (conta nasce pendente), os avisos de
// "aguardando aprovação" / "rejeitada" / "banco não criado" e o painel
// do admin (listar usuários, aprovar/rejeitar, mudar papel, ver os
// perfis Steam sincronizados de cada um).

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "./api";
import {
  authApprove,
  authCreateReset,
  authListUsers,
  authLogin,
  authRegister,
  authReject,
  authResetPassword,
  authSetRole,
  parseSteamIdInput,
  type AdminUserRow,
  type PublicUser,
} from "./auth";
import { Icon, ICONS } from "./ui";
import posterUrl from "./assets/deadlock-poster.jpg";

const inputClass =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";

function ErrorBox({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-[var(--red)]/15 px-4 py-3 text-sm font-semibold text-[var(--red)]">
      {message}
    </p>
  );
}

/** Moldura das telas de auth: marca d'água do Steam + cartão central. */
function AuthShell({
  title,
  subtitle,
  brand,
  children,
}: {
  title: string;
  subtitle: string;
  /** Marca no canto superior esquerdo; só o login usa "Monitor Deadlock". */
  brand?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,30rem)_1fr]">
      <main className="mx-auto w-full max-w-lg px-6 py-10 lg:px-10 lg:py-14">
        <p className="wide text-2xl font-black leading-[0.95] text-[var(--text)]">
          {brand ?? (
            <>
              Monitor
              <br />
              Steam
            </>
          )}
        </p>
        <h1 className="mt-12 text-3xl font-black leading-tight text-[var(--text)]">{title}</h1>
        <p className="mt-3 text-[var(--dim)]">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </main>
      <div
        aria-hidden="true"
        className="halftone-left hidden lg:block"
        style={{
          backgroundImage: `url(${posterUrl})`,
          /* O pôster tem 600×900: `cover` ampliava ~2,4× num painel largo e
             borrava o logo. Em altura cheia ele rende perto de 1:1 e fica nítido. */
          backgroundSize: "auto 100%",
          backgroundRepeat: "no-repeat",
          backgroundPosition: "center",
          backgroundColor: "var(--bg)",
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

export function LoginScreen({
  onAuthed,
  onPending,
  onRejected,
  onNotConfigured,
  onShowRegister,
}: {
  onAuthed: (user: PublicUser) => void;
  onPending: () => void;
  onRejected: () => void;
  onNotConfigured: () => void;
  onShowRegister: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Informa o e-mail e a senha.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const { user } = await authLogin(email.trim(), password);
      onAuthed(user);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 503 && e.code === "auth_not_configured") {
          onNotConfigured();
          return;
        }
        if (e.status === 403 && e.code === "account_pending") {
          onPending();
          return;
        }
        if (e.status === 403 && e.code === "account_rejected") {
          onRejected();
          return;
        }
        if (e.status === 429) {
          setError("Muitas tentativas — tenta de novo em alguns minutos.");
          return;
        }
        if (e.status === 401) {
          setError("E-mail ou senha inválidos.");
          return;
        }
      }
      setError(e instanceof Error ? e.message : "Não consegui entrar agora.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      brand={
        <>
          Monitor
          <br />
          Deadlock
        </>
      }
      title="Use seu ID Steam para acessar informações do Deadlock"
      subtitle="O acesso é só para contas aprovadas pelo administrador."
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
            E-mail
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="login-password" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
            Senha
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Sua senha"
            className={inputClass}
          />
        </div>
        <ErrorBox message={error} />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110 disabled:opacity-60"
        >
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-[var(--dim)]">
        Ainda não tem conta?{" "}
        <button
          type="button"
          onClick={onShowRegister}
          className="font-bold text-[var(--accent)] underline"
        >
          Criar conta
        </button>
      </p>
      <p className="mt-3 text-center text-sm text-[var(--dim)]">
        Conta nova só entra depois que o administrador aprovar. Esqueceu a
        senha? Pede ao administrador um link para criar outra.
      </p>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Nova senha: /redefinir#<token>. O token vem depois do "#", que o navegador
// não envia ao servidor nem a outros sites.
// ---------------------------------------------------------------------------

export function ResetScreen({ onDone }: { onDone: () => void }) {
  const [token] = useState(() => location.hash.slice(1));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [state, setState] = useState<"form" | "busy" | "done">("form");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setState("busy");
    try {
      await authResetPassword(token, password);
      history.replaceState(null, "", "/redefinir");
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não consegui trocar a senha agora.");
      setState("form");
    }
  }

  return (
    <AuthShell
      title={state === "done" ? "Senha trocada" : "Criar nova senha"}
      subtitle={
        state === "done"
          ? "As sessões abertas nessa conta foram encerradas. Entra com a senha nova."
          : "O link vale por 1 hora e só funciona uma vez."
      }
    >
      {state === "done" ? (
        <button type="button" onClick={onDone} className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)]">
          Ir para o login
        </button>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block text-sm font-bold text-[var(--text)]">
            Nova senha
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="De 8 a 128 caracteres"
              className={`${inputClass} mt-1.5 font-normal`}
            />
          </label>
          <ErrorBox message={error} />
          <button type="submit" disabled={state === "busy"} className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] disabled:opacity-60">
            {state === "busy" ? "Salvando…" : "Salvar nova senha"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Cadastro
// ---------------------------------------------------------------------------

export function RegisterScreen({
  onRegistered,
  onNotConfigured,
  onShowLogin,
}: {
  onRegistered: (user: PublicUser) => void;
  onNotConfigured: () => void;
  onShowLogin: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [steamInput, setSteamInput] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim().length < 1 || name.trim().length > 80) {
      setError("Informa um nome de 1 a 80 caracteres.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Informa um e-mail válido.");
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError("A senha precisa ter de 8 a 128 caracteres.");
      return;
    }
    let steamId: string | null = null;
    if (steamInput.trim() !== "") {
      steamId = parseSteamIdInput(steamInput);
      if (!steamId) {
        setError("O SteamID precisa ser o número de 17 dígitos ou o link steamcommunity.com/profiles/<17 dígitos>. Nome personalizado (/id/…) não dá para resolver aqui — cola o link com o número.");
        return;
      }
    }
    setError("");
    setBusy(true);
    try {
      const { user } = await authRegister(name.trim(), email.trim(), password, steamId);
      onRegistered(user);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.status === 503 && e.code === "auth_not_configured") {
          onNotConfigured();
          return;
        }
        if (e.status === 429) {
          setError("Muitas tentativas — tenta de novo em alguns minutos.");
          return;
        }
        if (e.status === 409) {
          setError("Já existe uma conta com esse e-mail.");
          return;
        }
        if (e.status === 400) {
          setError(e.message);
          return;
        }
      }
      setError(e instanceof Error ? e.message : "Não consegui criar a conta agora.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Criar conta"
      subtitle="Qualquer pessoa cria a conta sozinha — mas ela só libera o acesso depois que o administrador aprovar."
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label htmlFor="register-name" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
            Nome
          </label>
          <input
            id="register-name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Seu nome"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="register-email" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
            E-mail
          </label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="register-password" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
            Senha
          </label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo de 8 caracteres"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="register-steamid" className="mb-1.5 block text-sm font-bold text-[var(--text)]">
            SteamID (opcional)
          </label>
          <input
            id="register-steamid"
            type="text"
            autoComplete="off"
            value={steamInput}
            onChange={(e) => setSteamInput(e.target.value)}
            placeholder="7656119… ou link do perfil"
            className={`${inputClass}`}
          />
          <p className="mt-1.5 text-sm text-[var(--dim)]">
            Aceita o SteamID64 (17 dígitos) ou o link
            steamcommunity.com/profiles/… — é o perfil que o administrador
            vai ver na lista de usuários.
          </p>
        </div>
        <ErrorBox message={error} />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110 disabled:opacity-60"
        >
          {busy ? "Criando conta…" : "Criar conta"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-[var(--dim)]">
        Já tem conta?{" "}
        <button
          type="button"
          onClick={onShowLogin}
          className="font-bold text-[var(--accent)] underline"
        >
          Entrar
        </button>
      </p>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Avisos de estado da conta
// ---------------------------------------------------------------------------

export function RegisteredScreen({
  user,
  onGoToLogin,
}: {
  user: PublicUser;
  onGoToLogin: () => void;
}) {
  const isAdmin = user.role === "admin";
  return (
    <AuthShell
      title={isAdmin ? "Conta de administrador criada" : "Conta criada"}
      subtitle={
        isAdmin
          ? "Você é a primeira conta — virou administrador. Faça login para entrar e aprovar os amigos."
          : "Sua conta está aguardando aprovação do administrador. Assim que ele aprovar, você consegue entrar com este e-mail e senha."
      }
    >
      <p className="text-sm text-[var(--dim)]">
        <span className="font-bold text-[var(--text)]">{user.name}</span> · {user.email}
      </p>
      <button
        type="button"
        onClick={onGoToLogin}
        className="mt-5 w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110"
      >
        Ir para o login
      </button>
    </AuthShell>
  );
}

export function PendingScreen({ onBackToLogin }: { onBackToLogin: () => void }) {
  return (
    <AuthShell
      title="Aguardando aprovação do administrador"
      subtitle="Sua conta foi criada, mas ainda não foi aprovada — por isso você não consegue entrar. Avisa o administrador (Pablo) para ele aprovar no painel de usuários."
    >
      <button
        type="button"
        onClick={onBackToLogin}
        className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110"
      >
        Voltar ao login
      </button>
    </AuthShell>
  );
}

export function RejectedScreen({ onBackToLogin }: { onBackToLogin: () => void }) {
  return (
    <AuthShell
      title="Conta rejeitada"
      subtitle="Sua conta foi rejeitada pelo administrador, então o acesso está bloqueado. Se foi engano, fala com ele — ele pode aprovar de novo no painel."
    >
      <button
        type="button"
        onClick={onBackToLogin}
        className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110"
      >
        Voltar ao login
      </button>
    </AuthShell>
  );
}

export function NotConfiguredScreen() {
  return (
    <AuthShell
      title="O login ainda não foi configurado"
      subtitle="O banco de contas do Monitor Steam ainda não existe — falta criar o Redis no painel da Vercel (projeto monitor-steam → Storage → Create Database → Redis). Depois disso, basta recarregar esta página."
    >
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="w-full rounded-xl bg-[var(--accent)] px-4 py-3.5 text-base font-extrabold text-[var(--on-accent)] hover:brightness-110"
      >
        Recarregar a página
      </button>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Painel do administrador
// ---------------------------------------------------------------------------

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function statusLabel(status: AdminUserRow["status"]): string {
  if (status === "approved") return "Aprovado";
  if (status === "pending") return "Pendente";
  return "Rejeitado";
}

export function AdminPanel({
  me,
  onClose,
  setNotice,
}: {
  me: PublicUser;
  onClose: () => void;
  setNotice: (text: string) => void;
}) {
  const [users, setUsers] = useState<AdminUserRow[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<{ userId: string; url: string } | null>(null);

  async function createReset(userId: string) {
    setBusyId(userId);
    setError("");
    try {
      const { token } = await authCreateReset(userId);
      setResetLink({ userId, url: `${location.origin}/redefinir#${token}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não consegui gerar o link.");
    } finally {
      setBusyId(null);
    }
  }

  async function load() {
    setError("");
    try {
      const { users: rows } = await authListUsers();
      setUsers(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não consegui carregar os usuários.");
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act(userId: string, fn: (id: string) => Promise<{ user: PublicUser }>, okMsg: string) {
    setBusyId(userId);
    setError("");
    try {
      await fn(userId);
      await load();
      setNotice(okMsg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "A ação falhou.");
    } finally {
      setBusyId(null);
    }
  }

  const pending = users?.filter((u) => u.status === "pending") ?? [];
  const others = users?.filter((u) => u.status !== "pending") ?? [];

  function userCard(u: AdminUserRow) {
    const busy = busyId === u.id;
    const isSelf = u.id === me.id;
    return (
      <li key={u.id} className="rounded-2xl bg-[var(--surface-2)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-base font-extrabold text-[var(--text)]">
              {u.name}
              {isSelf && <span className="ml-2 text-xs font-bold text-[var(--dim)]">(você)</span>}
            </p>
            <p className="truncate text-sm text-[var(--dim)]">{u.email}</p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {statusLabel(u.status)} · {u.role === "admin" ? "Administrador" : "Usuário comum"} ·{" "}
              pedido em {formatDateTime(u.createdAt)}
              {u.lastLoginAt && <> · último login {formatDateTime(u.lastLoginAt)}</>}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
              u.status === "pending"
                ? "bg-[var(--amber)]/10 text-[var(--amber)]"
                : u.status === "approved"
                  ? "bg-[var(--green)]/10 text-[var(--green)]"
                  : "bg-[var(--red)]/15 text-[var(--red)]"
            }`}
          >
            {statusLabel(u.status)}
          </span>
        </div>

        <div className="mt-3">
          <p className="text-sm font-bold text-[var(--text)]">Perfis Steam sincronizados</p>
          {u.profiles.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--dim)]">
              Nenhum perfil sincronizado ainda — aparece aqui quando a pessoa entrar no app.
            </p>
          ) : (
            <ul className="mt-1 space-y-1">
              {u.profiles.map((p) => (
                <li key={p.id} className="text-sm">
                  <a
                    href={`https://steamcommunity.com/profiles/${p.steamId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-[var(--accent)] underline"
                  >
                    {p.name}
                  </a>{" "}
                  <span className="text-xs text-[var(--dim)]">{p.steamId}</span>
                </li>
              ))}
            </ul>
          )}
          {u.steamId && (
            <p className="mt-1 text-sm text-[var(--dim)]">
              SteamID informado no cadastro:{" "}
              <a
                href={`https://steamcommunity.com/profiles/${u.steamId}`}
                target="_blank"
                rel="noreferrer"
                className="font-bold text-[var(--accent)] underline"
              >
                {u.steamId}
              </a>
            </p>
          )}
          {u.profilesUpdatedAt && (
            <p className="mt-1 text-xs text-[var(--dim)]">
              Perfis atualizados em {formatDateTime(u.profilesUpdatedAt)}
            </p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {u.status !== "approved" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(u.id, authApprove, `${u.name} aprovado.`)}
              className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-extrabold text-[var(--on-accent)] hover:brightness-110 disabled:opacity-60"
            >
              Aprovar
            </button>
          )}
          {!isSelf && u.status !== "rejected" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(u.id, authReject, `${u.name} rejeitado.`)}
              className="rounded-xl bg-[var(--surface)] px-4 py-2.5 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--border)] disabled:opacity-60"
            >
              Rejeitar
            </button>
          )}
          {u.role === "user" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(u.id, (id) => authSetRole(id, "admin"), `${u.name} agora é administrador.`)}
              className="rounded-xl bg-[var(--surface)] px-4 py-2.5 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--border)] disabled:opacity-60"
            >
              Tornar administrador
            </button>
          ) : (
            !isSelf && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void act(u.id, (id) => authSetRole(id, "user"), `${u.name} agora é usuário comum.`)}
                className="rounded-xl bg-[var(--surface)] px-4 py-2.5 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--border)] disabled:opacity-60"
              >
                Tornar usuário comum
              </button>
            )
          )}
          {u.status === "approved" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void createReset(u.id)}
              className="rounded-xl bg-[var(--surface)] px-4 py-2.5 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--border)] disabled:opacity-60"
            >
              Gerar link de nova senha
            </button>
          )}
        </div>
        {resetLink?.userId === u.id && (
          <label className="mt-3 block text-sm font-bold text-[var(--text)]">
            Copia e manda só para {u.name}. Vale 1 hora, uma vez.
            <input readOnly value={resetLink.url} onFocus={(e) => e.target.select()} className={`${inputClass} mt-1.5 font-normal`} />
          </label>
        )}
      </li>
    );
  }

  return (
    <div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black leading-tight text-[var(--text)]">Usuários</h1>
        <button
          type="button"
          onClick={onClose}
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
        >
          <Icon path={ICONS.x} className="h-4 w-4" />
          Voltar
        </button>
      </div>
      <p className="mt-2 text-[var(--dim)]">
        Quem se cadastra nasce pendente e só entra depois da sua aprovação.
        Rejeitar tira o acesso na hora, mesmo com a pessoa já logada. Se
        alguém esquecer a senha, gere um link de nova senha e mande só para
        essa pessoa.
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-[var(--red)]/15 px-4 py-3 text-sm font-semibold text-[var(--red)]">
          {error}
        </p>
      )}

      {users === null ? (
        <p className="mt-6 text-center text-[var(--dim)]">Carregando usuários…</p>
      ) : users.length === 0 ? (
        <p className="mt-6 rounded-3xl bg-[var(--surface)] px-4 py-8 text-center text-[var(--dim)]">
          Nenhum usuário cadastrado ainda.
        </p>
      ) : (
        <>
          {pending.length > 0 && (
            <section aria-label="Pedidos pendentes" className="mt-6">
              <h2 className="mb-3 text-lg font-extrabold text-[var(--text)]">
                Aguardando aprovação ({pending.length})
              </h2>
              <ul className="space-y-3">{pending.map(userCard)}</ul>
            </section>
          )}
          {others.length > 0 && (
            <section aria-label="Outros usuários" className="mt-6">
              <h2 className="mb-3 text-lg font-extrabold text-[var(--text)]">
                Aprovados e rejeitados ({others.length})
              </h2>
              <ul className="space-y-3">{others.map(userCard)}</ul>
            </section>
          )}
        </>
      )}
      <button
        type="button"
        onClick={() => void load()}
        className="mt-6 w-full rounded-xl bg-[var(--surface)] px-5 py-3 font-extrabold text-[var(--text)] hover:bg-[var(--surface-2)]"
      >
        Atualizar lista
      </button>
    </div>
  );
}
