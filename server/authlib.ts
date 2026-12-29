// Monitor Steam — helpers de autenticação compartilhados (servidor).
//
// Usado por api/auth.ts (endpoints de login/cadastro) e, na Frente 2,
// por api/steam.ts e api/deadlock.ts (o `requireSession()` no topo de
// cada handler, para o app inteiro ficar atrás do login).
//
// Regras de segurança (ver docs/AUTH-ARCHITECTURE.md):
//   - Senha: scrypt do node:crypto (nativo, sem dependência), com salt
//     aleatório por usuário. NUNCA texto claro, NUNCA no bundle do
//     cliente, NUNCA no repositório. O hash vive só no Redis.
//   - Sessão: token opaco aleatório (32 bytes), guardado no Redis com
//     TTL de 30 dias; no navegador vai só num cookie httpOnly. Não há
//     JWT e não há segredo de assinatura para gerenciar.
//   - A autorização é revalidada a cada request a partir do registro
//     do usuário no Redis (não do conteúdo da sessão): conta rejeitada
//     ou pendente perde o acesso mesmo com o cookie ainda válido.

import { createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import {
  KvError,
  kvDel,
  kvExpire,
  kvGet,
  kvIncr,
  kvSet,
} from "./kv.js";

/** scrypt com options (o promisify direto não aceita o 4º argumento). */
function scryptP(
  password: string,
  salt: Buffer,
  keyLen: number,
  opts: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keyLen, opts, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

// ---------------------------------------------------------------------------
// Tipos (o registro que vive no Redis; o cliente só vê PublicUser)
// ---------------------------------------------------------------------------

export type UserRole = "admin" | "user";
export type UserStatus = "pending" | "approved" | "rejected";

/** Registro completo da conta, guardado em `msauth:user:<id>`. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  /** Hash scrypt — nunca sai do servidor (ver hashPassword). */
  passwordHash: string;
  /** Sessões criadas antes disto não valem mais (ISO). */
  sessionsValidAfter?: string;
  role: UserRole;
  status: UserStatus;
  /** SteamID64 informado no cadastro (opcional, pode ser null). */
  steamId: string | null;
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  lastLoginAt: string | null;
}

/** O que o cliente pode ver de uma conta (sem passwordHash). */
export type PublicUser = Omit<AuthUser, "passwordHash">;

export function toPublicUser(user: AuthUser): PublicUser {
  const { passwordHash: _passwordHash, ...pub } = user;
  return pub;
}

/** Perfil Steam sincronizado (SEM apiKey — o valor da chave nunca vai
 *  para o cliente; `hasStoredKey` só diz se há uma chave guardada na
 *  conta, ver server/steamKeys.ts). */
export interface SteamProfileRef {
  id: string;
  name: string;
  steamId: string;
  /** True quando a conta tem uma chave guardada para este perfil. */
  hasStoredKey?: boolean;
}

export interface SyncedProfiles {
  profiles: SteamProfileRef[];
  activeId: string | null;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Chaves no Redis (prefixo msauth: — nada fora dele pertence ao login)
// ---------------------------------------------------------------------------

export const USERS_SET = "msauth:users";
export const ADMIN_CLAIM_KEY = "msauth:meta:admin-id";

export function userKey(id: string): string {
  return `msauth:user:${id}`;
}

export function emailKey(email: string): string {
  return `msauth:email:${normalizeEmail(email)}`;
}

export function sessionKey(token: string): string {
  return `msauth:session:${token}`;
}

/** O link guarda o token; o banco, só o hash dele. */
export function resetKey(token: string): string {
  return `msauth:reset:${createHash("sha256").update(token).digest("hex")}`;
}

export function profilesKey(userId: string): string {
  return `msauth:profiles:${userId}`;
}

export function rateLimitKey(kind: string, id: string): string {
  return `msauth:rl:${kind}:${id}`;
}

// ---------------------------------------------------------------------------
// Senhas — scrypt (node:crypto, sem dependência)
// ---------------------------------------------------------------------------

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 64;
const SCRYPT_SALT_LEN = 16;

/** Formato: scrypt$v1$<N>$<r>$<p>$<salt hex>$<hash hex> */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_LEN);
  const derived = await scryptP(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return [
    "scrypt",
    "v1",
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("hex"),
    derived.toString("hex"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 7 || parts[0] !== "scrypt" || parts[1] !== "v1") {
    return false;
  }
  const n = Number(parts[2]);
  const r = Number(parts[3]);
  const p = Number(parts[4]);
  const salt = Buffer.from(parts[5] ?? "", "hex");
  const expected = Buffer.from(parts[6] ?? "", "hex");
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  if (salt.length !== SCRYPT_SALT_LEN || expected.length !== SCRYPT_KEY_LEN) {
    return false;
  }
  let derived: Buffer;
  try {
    derived = await scryptP(password, salt, SCRYPT_KEY_LEN, {
      N: n,
      r,
      p,
    });
  } catch {
    return false;
  }
  // timingSafeEqual exige buffers do mesmo tamanho — garantido acima.
  return timingSafeEqual(derived, expected);
}

// ---------------------------------------------------------------------------
// Sessões — token opaco + cookie httpOnly
// ---------------------------------------------------------------------------

export const SESSION_COOKIE = "ms_session";
/** 30 dias, em segundos — igual no Redis (TTL) e no cookie (Max-Age). */
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface SessionRecord {
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function sessionCookieHeader(token: string): string {
  return (
    `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; ` +
    `Path=/; Max-Age=${SESSION_TTL_SECONDS}`
  );
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

/** Lê o token do cabeçalho Cookie. `headers` é o objeto que a Vercel
 *  entrega em req.headers (chaves em minúsculas). */
export function readSessionToken(req: {
  headers?: Record<string, string | string[] | undefined>;
}): string | null {
  const raw = req.headers?.cookie;
  const cookie = Array.isArray(raw) ? raw.join("; ") : (raw ?? "");
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      const value = rest.join("=").trim();
      return value === "" ? null : value;
    }
  }
  return null;
}

/** Cria a sessão no Redis (com TTL) e devolve o token. */
export async function createSession(userId: string): Promise<string> {
  const token = newSessionToken();
  const now = Date.now();
  const record: SessionRecord = {
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_SECONDS * 1000).toISOString(),
  };
  await kvSet(sessionKey(token), JSON.stringify(record), {
    ex: SESSION_TTL_SECONDS,
  });
  return token;
}

export async function deleteSession(token: string): Promise<void> {
  await kvDel(sessionKey(token));
}

// ---------------------------------------------------------------------------
// Autorização — revalidada a cada request a partir do Redis
// ---------------------------------------------------------------------------

export class AuthApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AuthApiError";
    this.status = status;
    this.code = code;
  }
}

/** Carrega o usuário dono da sessão do cookie, ou null sem sessão. */
export async function getSessionUser(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<{ user: AuthUser; token: string } | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  let raw: string | null;
  try {
    raw = await kvGet(sessionKey(token));
  } catch (e) {
    if (e instanceof KvError) throw e;
    throw e;
  }
  if (!raw) return null;
  let session: SessionRecord;
  try {
    session = JSON.parse(raw) as SessionRecord;
  } catch {
    return null;
  }
  if (typeof session.userId !== "string" || session.userId === "") {
    return null;
  }
  const userRaw = await kvGet(userKey(session.userId));
  if (!userRaw) return null;
  let user: AuthUser;
  try {
    user = JSON.parse(userRaw) as AuthUser;
  } catch {
    return null;
  }
  // Trocar a senha encerra todas as sessões abertas antes dela.
  if (user.sessionsValidAfter && session.createdAt < user.sessionsValidAfter) return null;
  return { user, token };
}

/**
 * Exige sessão válida E conta aprovada. Devolve o usuário.
 * Lança AuthApiError (a Frente 2 converte para o envelope de erro):
 *   401 not_authenticated — sem cookie ou sessão expirada/inexistente
 *   403 account_pending   — conta criada, aguardando aprovação do admin
 *   403 account_rejected  — conta rejeitada pelo admin
 *   503 auth_not_configured — o Redis ainda não existe (ver kv.ts)
 * O KV ausente vira 503 aqui (e não 500) para o cliente mostrar a
 * mensagem certa: "o banco de contas ainda não foi criado".
 */
export async function requireSession(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<AuthUser> {
  let found: { user: AuthUser; token: string } | null;
  try {
    found = await getSessionUser(req);
  } catch (e) {
    if (e instanceof KvError && e.code === "kv_not_configured") {
      throw new AuthApiError(
        503,
        "auth_not_configured",
        "O login ainda não foi configurado: o banco de contas não existe.",
      );
    }
    throw new AuthApiError(
      500,
      "internal_error",
      "Não consegui verificar sua sessão agora.",
    );
  }
  if (!found) {
    throw new AuthApiError(
      401,
      "not_authenticated",
      "Você precisa entrar para usar o Monitor Steam.",
    );
  }
  if (found.user.status === "pending") {
    throw new AuthApiError(
      403,
      "account_pending",
      "Sua conta ainda está aguardando aprovação do administrador.",
    );
  }
  if (found.user.status === "rejected") {
    throw new AuthApiError(
      403,
      "account_rejected",
      "Sua conta foi rejeitada pelo administrador.",
    );
  }
  return found.user;
}

/** Exige sessão válida, conta aprovada E papel de administrador. */
export async function requireAdmin(req: {
  headers?: Record<string, string | string[] | undefined>;
}): Promise<AuthUser> {
  const user = await requireSession(req);
  if (user.role !== "admin") {
    throw new AuthApiError(
      403,
      "forbidden",
      "Só o administrador pode fazer isso.",
    );
  }
  return user;
}

// ---------------------------------------------------------------------------
// Validação de entrada (mesmos limites no servidor e no cliente)
// ---------------------------------------------------------------------------

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const e = normalizeEmail(email);
  if (e.length < 3 || e.length > 254) return false;
  // Suficiente para cadastro: um @, algo antes e um domínio com ponto.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

export function isValidPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128;
}

export function isValidName(name: string): boolean {
  const n = name.trim();
  return n.length >= 1 && n.length <= 80;
}

export function isValidSteamId(steamId: string): boolean {
  return /^\d{17}$/.test(steamId);
}

// ---------------------------------------------------------------------------
// Rate limiting — INCR atômico + EXPIRE na primeira batida da janela
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  allowed: boolean;
  /** Tentativas restantes nesta janela (0 quando bloqueado). */
  remaining: number;
}

export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const count = await kvIncr(key);
  if (count === 1) {
    // Primeira batida da janela: arma a expiração. Se outro request
    // paralelo também viu 1, o EXPIRE repetido é inofensivo.
    await kvExpire(key, windowSeconds);
  }
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}

/** Limites da Frente 1 (ver docs/AUTH-ARCHITECTURE.md). */
export const RATE_LIMITS = {
  /** Login por IP: 10 tentativas a cada 15 min. */
  loginByIp: { limit: 10, windowSeconds: 15 * 60 },
  /** Login por e-mail + IP: 5 tentativas a cada 15 min. Inclui o IP para
   *  que errar a senha de alguém não bloqueie o dono da conta. */
  loginByEmailIp: { limit: 5, windowSeconds: 15 * 60 },
  /** Teto por e-mail somando todos os IPs, contra ataque distribuído. */
  loginByEmail: { limit: 100, windowSeconds: 15 * 60 },
  /** Cadastro por IP: 5 cadastros por hora. */
  registerByIp: { limit: 5, windowSeconds: 60 * 60 },
} as const;
