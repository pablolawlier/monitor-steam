// Monitor Steam — cliente da API de autenticação (POST /api/auth).
//
// A sessão vive só no cookie httpOnly `ms_session` (o navegador envia
// sozinho por ser mesma origem); aqui só vão os dados do formulário.
// A chave da API da Steam NUNCA passa por aqui — só {id, name, steamId}
// sincronizam com o servidor (ver docs/AUTH-ARCHITECTURE.md, seção 5).

import { ApiError } from "./api";

export type UserRole = "admin" | "user";
export type UserStatus = "pending" | "approved" | "rejected";

/** Conta como o servidor a devolve (sem passwordHash, nunca). */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  steamId: string | null;
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  lastLoginAt: string | null;
}

/** Perfil Steam sincronizado (SEM apiKey). */
export interface SteamProfileRef {
  id: string;
  name: string;
  steamId: string;
}

export interface AuthMeResponse {
  user: PublicUser;
  profiles: SteamProfileRef[];
  activeId: string | null;
}

/** Linha do painel do admin: conta + perfis Steam sincronizados. */
export interface AdminUserRow extends PublicUser {
  profiles: SteamProfileRef[];
  profilesUpdatedAt: string | null;
}

async function postAuth<T>(op: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, ...body }),
  });
  const json = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const err = (json as { error?: { code: string; message: string } } | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "http_error",
      err?.message ?? `A requisição falhou (${res.status}).`,
    );
  }
  return json as T;
}

/** Quem está logado (200) — 401 sem sessão, 403 pendente/rejeitada,
 *  503 quando o banco de contas ainda não existe. */
export async function authMe(): Promise<AuthMeResponse> {
  return postAuth<AuthMeResponse>("me", {});
}

export async function authLogin(
  email: string,
  password: string,
): Promise<{ user: PublicUser }> {
  return postAuth<{ user: PublicUser }>("login", { email, password });
}

export async function authRegister(
  name: string,
  email: string,
  password: string,
  steamId: string | null,
): Promise<{ user: PublicUser }> {
  return postAuth<{ user: PublicUser }>("register", { name, email, password, steamId });
}

/** Sair: sem sessão o servidor responde 401 — que aqui também é
 *  "já saiu", então não vira erro. */
export async function authLogout(): Promise<void> {
  try {
    await postAuth<{ ok: boolean }>("logout", {});
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return;
    throw e;
  }
}

/** Sobe os perfis locais (sem apiKey) e devolve o que ficou guardado. */
export async function authSyncProfiles(
  profiles: SteamProfileRef[],
  activeId: string | null,
): Promise<{ profiles: SteamProfileRef[]; activeId: string | null }> {
  return postAuth<{ profiles: SteamProfileRef[]; activeId: string | null }>(
    "sync-profiles",
    { profiles, activeId },
  );
}

export async function authListUsers(): Promise<{ users: AdminUserRow[] }> {
  return postAuth<{ users: AdminUserRow[] }>("list-users", {});
}

export async function authApprove(userId: string): Promise<{ user: PublicUser }> {
  return postAuth<{ user: PublicUser }>("approve", { userId });
}

export async function authReject(userId: string): Promise<{ user: PublicUser }> {
  return postAuth<{ user: PublicUser }>("reject", { userId });
}

export async function authSetRole(
  userId: string,
  role: UserRole,
): Promise<{ user: PublicUser }> {
  return postAuth<{ user: PublicUser }>("set-role", { userId, role });
}

/** Admin: cria um token de uso único (1 hora) para a pessoa trocar a senha. */
export async function authCreateReset(userId: string): Promise<{ token: string }> {
  return postAuth<{ token: string }>("create-reset", { userId });
}

export async function authResetPassword(token: string, password: string): Promise<void> {
  await postAuth<{ ok: boolean }>("reset-password", { token, password });
}

export interface AlertStatus {
  configured: boolean;
  news: boolean;
  rank: boolean;
}

/** Avisos no Discord. A URL do webhook só sobe, nunca volta. */
export async function authAlerts(
  action: "get" | "save" | "remove",
  body: { webhook?: string; news?: boolean; rank?: boolean } = {},
): Promise<AlertStatus> {
  return postAuth<AlertStatus>(`alerts-${action}`, body);
}

/**
 * Extrai um SteamID64 de um texto colado no cadastro: o SteamID cru
 * (17 dígitos) ou um link `steamcommunity.com/profiles/<17 dígitos>`.
 * Nomes personalizados (/id/…) não dá para resolver sem estar logado
 * — o `resolve` do servidor fica atrás do login — então o cadastro
 * aceita só esses dois formatos e explica isso na tela.
 */
export function parseSteamIdInput(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  if (/^\d{17}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
  return match?.[1] ?? null;
}
