// Monitor Steam — endpoint de autenticação.
//
// POST /api/auth com `{ op, ... }` (mesmo padrão de /api/steam).
// Armazenamento: Redis Upstash via REST (api/kv.ts); senhas com scrypt,
// sessões por token opaco em cookie httpOnly (api/authlib.ts).
// Contrato completo em docs/AUTH-ARCHITECTURE.md, seção 4.
//
// Ops públicas (sem sessão): register, login.
// Ops com sessão: logout, me, sync-profiles, save-steam-key,
// delete-steam-key.
// Ops só de admin: list-users, approve, reject, set-role, create-reset.
// Senha: reset-password (com o token do link). Avisos: alerts-get/save/remove.
// Metas do Deadlock: goals-get/save.
//
// Sem o Redis configurado, qualquer op responde 503 auth_not_configured
// (o banco ainda não existe — ver docs/AUTH-ARCHITECTURE.md, seção 2).

import { randomBytes, randomUUID } from "node:crypto";
import { loadGoals, parseGoals, saveGoals } from "../server/goals.js";
import { isDiscordWebhook, loadAlerts, removeAlerts, saveAlerts, sendDiscord } from "../server/alerts.js";
import {
  deleteStoredSteamKey,
  isValidSteamApiKey,
  saveStoredSteamKey,
  SteamKeyError,
  steamKeyRedisKey,
  steamKeysConfigured,
  verifySteamKey,
} from "../server/steamKeys.js";
import {
  KvError,
  kvCommand,
  kvConfigured,
  kvDel,
  kvGet,
  kvMGet,
  kvSAdd,
  kvSMembers,
  kvSet,
} from "../server/kv.js";
import {
  ADMIN_CLAIM_KEY,
  AuthApiError,
  RATE_LIMITS,
  USERS_SET,
  checkRateLimit,
  clearSessionCookieHeader,
  createSession,
  deleteSession,
  emailKey,
  hashPassword,
  isValidEmail,
  isValidName,
  isValidPassword,
  isValidSteamId,
  normalizeEmail,
  profilesKey,
  rateLimitKey,
  readSessionToken,
  requireAdmin,
  requireSession,
  resetKey,
  sessionCookieHeader,
  toPublicUser,
  userKey,
  verifyPassword,
  type AuthUser,
  type PublicUser,
  type SteamProfileRef,
  type SyncedProfiles,
} from "../server/authlib.js";

// ---------------------------------------------------------------------------
// Tipos mínimos da Vercel (sem @vercel/node — igual a api/steam.ts).
// ---------------------------------------------------------------------------

interface VercelRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function errBody(code: string, message: string): { error: { code: string; message: string } } {
  return { error: { code, message } };
}

/** IP do cliente: primeiro da lista x-forwarded-for (a Vercel preenche). */
function clientIp(req: VercelRequest): string {
  const xff = req.headers?.["x-forwarded-for"];
  const first = Array.isArray(xff) ? xff[0] : xff;
  const ip = first?.split(",")[0]?.trim();
  return ip && ip !== "" ? ip : "unknown";
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asOptString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : null;
}

/** E-mail que pode ser o primeiro admin (opcional, ver doc seção 2). */
function adminEmailAllowlist(): string | null {
  const raw = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return raw && raw !== "" ? raw : null;
}

async function loadUser(id: string): Promise<AuthUser | null> {
  const raw = await kvGet(userKey(id));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

async function saveUser(user: AuthUser): Promise<void> {
  await kvSet(userKey(user.id), JSON.stringify(user));
}

async function loadProfiles(userId: string): Promise<SyncedProfiles> {
  const raw = await kvGet(profilesKey(userId));
  if (!raw) return { profiles: [], activeId: null, updatedAt: "" };
  try {
    const parsed = JSON.parse(raw) as SyncedProfiles;
    if (!Array.isArray(parsed.profiles)) return { profiles: [], activeId: null, updatedAt: "" };
    return {
      profiles: parsed.profiles,
      activeId: typeof parsed.activeId === "string" ? parsed.activeId : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return { profiles: [], activeId: null, updatedAt: "" };
  }
}

/** Valida a lista de perfis do sync-profiles; devolve os refs limpos
 *  (sem apiKey — qualquer campo apiKey que chegar é descartado). */
function cleanProfiles(value: unknown): SteamProfileRef[] | null {
  if (!Array.isArray(value) || value.length > 20) return null;
  const seen = new Set<string>();
  const out: SteamProfileRef[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const rec = item as Record<string, unknown>;
    const id = asString(rec.id);
    const name = asString(rec.name);
    const steamId = asString(rec.steamId);
    if (!id || id.trim() === "") return null;
    if (!name || !isValidName(name)) return null;
    if (!steamId || !isValidSteamId(steamId)) return null;
    if (seen.has(id)) return null;
    seen.add(id);
    out.push({ id, name: name.trim(), steamId });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Handlers por op
// ---------------------------------------------------------------------------

async function handleRegister(
  body: Record<string, unknown>,
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const name = asString(body.name);
  const emailRaw = asString(body.email);
  const password = asString(body.password);
  const steamIdRaw = asOptString(body.steamId);

  if (!name || !isValidName(name)) {
    return { status: 400, json: errBody("invalid_name", "Informa um nome de 1 a 80 caracteres.") };
  }
  if (!emailRaw || !isValidEmail(emailRaw)) {
    return { status: 400, json: errBody("invalid_email", "Informa um e-mail válido.") };
  }
  if (!password || !isValidPassword(password)) {
    return { status: 400, json: errBody("invalid_password", "A senha precisa ter de 8 a 128 caracteres.") };
  }
  let steamId: string | null = null;
  if (steamIdRaw !== null && steamIdRaw.trim() !== "") {
    if (!isValidSteamId(steamIdRaw.trim())) {
      return { status: 400, json: errBody("invalid_steamid", "O SteamID precisa ter 17 dígitos.") };
    }
    steamId = steamIdRaw.trim();
  }

  const email = normalizeEmail(emailRaw);
  const ip = clientIp(req);
  const rl = await checkRateLimit(
    rateLimitKey("register:ip", ip),
    RATE_LIMITS.registerByIp.limit,
    RATE_LIMITS.registerByIp.windowSeconds,
  );
  if (!rl.allowed) {
    return { status: 429, json: errBody("too_many_attempts", "Muitas tentativas — tenta de novo em alguns minutos.") };
  }

  const existingId = await kvGet(emailKey(email));
  if (existingId) {
    return { status: 409, json: errBody("email_taken", "Já existe uma conta com esse e-mail.") };
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(password);

  // Reserva atômica do e-mail: se outra requisição ganhou a corrida, 409.
  const reserved = await kvSet(emailKey(email), id, { nx: true });
  if (reserved !== "OK") {
    return { status: 409, json: errBody("email_taken", "Já existe uma conta com esse e-mail.") };
  }

  // Primeira conta vira administradora (reserva atômica via SET NX).
  // Com ADMIN_EMAIL definido, só aquele e-mail pode reivindicar a vaga.
  let isAdmin = false;
  const allowlist = adminEmailAllowlist();
  if (allowlist === null || allowlist === email) {
    const claimedAdmin = await kvGet(ADMIN_CLAIM_KEY);
    if (!claimedAdmin) {
      const claimed = await kvSet(ADMIN_CLAIM_KEY, id, { nx: true });
      isAdmin = claimed === "OK";
    }
  }

  const user: AuthUser = {
    id,
    name: name.trim(),
    email,
    passwordHash,
    role: isAdmin ? "admin" : "user",
    status: isAdmin ? "approved" : "pending",
    steamId,
    createdAt: now,
    approvedAt: isAdmin ? now : null,
    approvedBy: isAdmin ? id : null,
    lastLoginAt: null,
  };
  await saveUser(user);
  await kvSAdd(USERS_SET, id);

  // Cadastro NÃO inicia sessão: mesmo o admin recém-criado faz login
  // em seguida (um único caminho de código, sem exceção).
  return { status: 201, json: { user: toPublicUser(user) } };
}

async function handleLogin(
  body: Record<string, unknown>,
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const emailRaw = asString(body.email);
  const password = asString(body.password);
  // E-mail inexistente e senha errada devolvem o mesmo 401, para não
  // revelar quais e-mails existem.
  const badCredentials = {
    status: 401,
    json: errBody("invalid_credentials", "E-mail ou senha inválidos."),
  };

  const ip = clientIp(req);
  const email = emailRaw ? normalizeEmail(emailRaw) : "";
  const rlIp = await checkRateLimit(
    rateLimitKey("login:ip", ip),
    RATE_LIMITS.loginByIp.limit,
    RATE_LIMITS.loginByIp.windowSeconds,
  );
  const tooMany = {
    status: 429,
    json: errBody("too_many_attempts", "Muitas tentativas — tenta de novo em alguns minutos."),
  };
  if (!rlIp.allowed) return tooMany;
  const emailId = email === "" ? "invalid" : email;
  const emailIpKey = rateLimitKey("login:email-ip", `${emailId}:${ip}`);
  const rlEmailIp = await checkRateLimit(
    emailIpKey,
    RATE_LIMITS.loginByEmailIp.limit,
    RATE_LIMITS.loginByEmailIp.windowSeconds,
  );
  if (!rlEmailIp.allowed) return tooMany;
  // Por último: um IP já bloqueado não gasta o teto da conta.
  const rlEmail = await checkRateLimit(
    rateLimitKey("login:email", emailId),
    RATE_LIMITS.loginByEmail.limit,
    RATE_LIMITS.loginByEmail.windowSeconds,
  );
  if (!rlEmail.allowed) return tooMany;

  if (!emailRaw || !password) return badCredentials;
  const id = await kvGet(emailKey(email));
  if (!id) return badCredentials;
  const user = await loadUser(id);
  if (!user) return badCredentials;
  if (!(await verifyPassword(password, user.passwordHash))) return badCredentials;

  if (user.status === "pending") {
    return {
      status: 403,
      json: errBody("account_pending", "Sua conta ainda está aguardando aprovação do administrador."),
    };
  }
  if (user.status === "rejected") {
    return {
      status: 403,
      json: errBody("account_rejected", "Sua conta foi rejeitada pelo administrador."),
    };
  }

  // Entrou: os erros anteriores deste aparelho não contam mais.
  await kvDel(emailIpKey).catch(() => 0);
  user.lastLoginAt = new Date().toISOString();
  await saveUser(user);
  const token = await createSession(user.id);
  return {
    status: 200,
    json: { user: toPublicUser(user) },
    setCookie: sessionCookieHeader(token),
  };
}

async function handleLogout(
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const token = readSessionToken(req);
  if (!token) {
    // Sem sessão: 401, mas limpa o cookie por higiene.
    return { status: 401, json: errBody("not_authenticated", "Você precisa entrar para usar o Monitor Steam."), setCookie: clearSessionCookieHeader() };
  }
  await deleteSession(token);
  return { status: 200, json: { ok: true }, setCookie: clearSessionCookieHeader() };
}

async function handleMe(
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const user = await requireSession(req);
  const synced = await loadProfiles(user.id);
  // Presença da chave guardada por perfil (uma leitura só). O valor
  // da chave nunca sai do servidor — só o booleano.
  let hasKey: boolean[] = synced.profiles.map(() => false);
  if (synced.profiles.length > 0) {
    try {
      const raws = await kvMGet(
        ...synced.profiles.map((p) => steamKeyRedisKey(user.id, p.steamId)),
      );
      hasKey = raws.map((r) => r !== null);
    } catch {
      hasKey = synced.profiles.map(() => false);
    }
  }
  const profiles = synced.profiles.map((p, i) => ({
    ...p,
    hasStoredKey: hasKey[i] ?? false,
  }));
  return {
    status: 200,
    json: { user: toPublicUser(user), profiles, activeId: synced.activeId },
  };
}

async function handleSyncProfiles(
  body: Record<string, unknown>,
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const user = await requireSession(req);
  const profiles = cleanProfiles(body.profiles);
  if (!profiles) {
    return {
      status: 400,
      json: errBody("invalid_profiles", "Perfis inválidos: até 20 perfis, cada um com id, nome (1–80 caracteres) e SteamID de 17 dígitos."),
    };
  }
  const activeIdValue = body.activeId;
  let activeId: string | null;
  if (activeIdValue === null || activeIdValue === undefined) {
    activeId = null;
  } else if (typeof activeIdValue === "string") {
    activeId = activeIdValue;
  } else {
    return { status: 400, json: errBody("invalid_profiles", "activeId precisa ser um dos ids dos perfis, ou null.") };
  }
  if (activeId !== null && !profiles.some((p) => p.id === activeId)) {
    return { status: 400, json: errBody("invalid_profiles", "activeId precisa ser um dos ids dos perfis, ou null.") };
  }
  const oldProfiles = (await loadProfiles(user.id)).profiles;
  const record: SyncedProfiles = { profiles, activeId, updatedAt: new Date().toISOString() };
  await kvSet(profilesKey(user.id), JSON.stringify(record));
  // Higiene: perfil removido da lista não deixa a chave guardada órfã.
  const removed = oldProfiles.filter((p) => !profiles.some((n) => n.steamId === p.steamId));
  if (removed.length > 0) {
    await kvDel(...removed.map((p) => steamKeyRedisKey(user.id, p.steamId))).catch(() => 0);
  }
  return { status: 200, json: { profiles, activeId } };
}

// --- Chave da Steam guardada na conta (server/steamKeys.ts) -------------

async function handleSaveSteamKey(
  body: Record<string, unknown>,
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const user = await requireSession(req);
  const steamId = asString(body.steamId);
  const apiKey = asString(body.apiKey);
  if (!steamId || !isValidSteamId(steamId)) {
    return { status: 400, json: errBody("invalid_steamid", "O SteamID precisa ter 17 dígitos.") };
  }
  if (!apiKey || !isValidSteamApiKey(apiKey.trim())) {
    return {
      status: 400,
      json: errBody("invalid_api_key", "A chave da API da Steam precisa ter 32 caracteres hexadecimais."),
    };
  }
  if (!steamKeysConfigured()) {
    return {
      status: 503,
      json: errBody(
        "key_storage_not_configured",
        "O servidor não está configurado para guardar chaves da Steam — a chave continua valendo só neste navegador.",
      ),
    };
  }
  // Verifica contra a Steam antes de guardar: chave inválida não persiste.
  const check = await verifySteamKey(apiKey.trim(), steamId);
  if (check === "invalid") {
    return {
      status: 400,
      json: errBody("invalid_api_key", "A Steam não aceitou essa chave. Confere e tenta de novo."),
    };
  }
  if (check === "unavailable") {
    return {
      status: 502,
      json: errBody("steam_unavailable", "Não consegui verificar a chave com a Steam agora — tenta de novo em instantes."),
    };
  }
  try {
    await saveStoredSteamKey(user.id, steamId, apiKey.trim());
  } catch (e) {
    if (e instanceof SteamKeyError && e.code === "key_storage_not_configured") {
      return { status: 503, json: errBody("key_storage_not_configured", "O servidor não está configurado para guardar chaves da Steam.") };
    }
    throw e;
  }
  return { status: 200, json: { ok: true, steamId, hasStoredKey: true } };
}

async function handleDeleteSteamKey(
  body: Record<string, unknown>,
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const user = await requireSession(req);
  const steamId = asString(body.steamId);
  if (!steamId || !isValidSteamId(steamId)) {
    return { status: 400, json: errBody("invalid_steamid", "O SteamID precisa ter 17 dígitos.") };
  }
  await deleteStoredSteamKey(user.id, steamId);
  return { status: 200, json: { ok: true, steamId, hasStoredKey: false } };
}

interface AdminUserRow extends PublicUser {
  profiles: SteamProfileRef[];
  profilesUpdatedAt: string | null;
}

async function loadAllUsers(): Promise<AuthUser[]> {
  const ids = await kvSMembers(USERS_SET);
  if (ids.length === 0) return [];
  const raws = await kvMGet(...ids.map((id) => userKey(id)));
  const users: AuthUser[] = [];
  for (const raw of raws) {
    if (!raw) continue;
    try {
      users.push(JSON.parse(raw) as AuthUser);
    } catch {
      // registro corrompido: ignora na listagem
    }
  }
  users.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return users;
}

async function handleListUsers(
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  await requireAdmin(req);
  const users = await loadAllUsers();
  const profileRaws = await kvMGet(...users.map((u) => profilesKey(u.id)));
  const rows: AdminUserRow[] = users.map((u, i) => {
    const pub = toPublicUser(u);
    let profiles: SteamProfileRef[] = [];
    let profilesUpdatedAt: string | null = null;
    const raw = profileRaws[i];
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as SyncedProfiles;
        if (Array.isArray(parsed.profiles)) profiles = parsed.profiles;
        if (typeof parsed.updatedAt === "string" && parsed.updatedAt !== "") {
          profilesUpdatedAt = parsed.updatedAt;
        }
      } catch {
        // perfis corrompidos: lista vazia
      }
    }
    return { ...pub, profiles, profilesUpdatedAt };
  });
  return { status: 200, json: { users: rows } };
}

async function handleApproveReject(
  body: Record<string, unknown>,
  req: VercelRequest,
  approve: boolean,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  const admin = await requireAdmin(req);
  const userId = asString(body.userId);
  if (!userId) {
    return { status: 400, json: errBody("invalid_body", "Informa o userId.") };
  }
  const target = await loadUser(userId);
  if (!target) {
    return { status: 404, json: errBody("user_not_found", "Usuário não encontrado.") };
  }
  if (!approve && target.id === admin.id) {
    return { status: 400, json: errBody("cannot_reject_self", "O administrador não pode rejeitar a própria conta.") };
  }
  if (approve) {
    // Idempotente: aprovar quem já está aprovado devolve a conta.
    if (target.status !== "approved") {
      target.status = "approved";
      target.approvedAt = new Date().toISOString();
      target.approvedBy = admin.id;
      await saveUser(target);
    }
  } else {
    target.status = "rejected";
    await saveUser(target);
  }
  return { status: 200, json: { user: toPublicUser(target) } };
}

async function handleSetRole(
  body: Record<string, unknown>,
  req: VercelRequest,
): Promise<{ status: number; json: unknown; setCookie?: string }> {
  await requireAdmin(req);
  const userId = asString(body.userId);
  const role = asString(body.role);
  if (!userId) {
    return { status: 400, json: errBody("invalid_body", "Informa o userId.") };
  }
  if (role !== "admin" && role !== "user") {
    return { status: 400, json: errBody("invalid_role", "O papel precisa ser \"admin\" ou \"user\".") };
  }
  const target = await loadUser(userId);
  if (!target) {
    return { status: 404, json: errBody("user_not_found", "Usuário não encontrado.") };
  }
  if (role === "user" && target.role === "admin") {
    const users = await loadAllUsers();
    // Só conta quem consegue entrar: admin rejeitado ou pendente não administra.
    const otherAdmin = users.some(
      (u) => u.id !== target.id && u.role === "admin" && u.status === "approved",
    );
    if (!otherAdmin) {
      return { status: 400, json: errBody("last_admin", "Não dá para rebaixar o único administrador.") };
    }
  }
  target.role = role;
  await saveUser(target);
  return { status: 200, json: { user: toPublicUser(target) } };
}

// --- Senha esquecida: o admin gera um link de uso único, válido por 1 hora.

type Out = { status: number; json: unknown; setCookie?: string };

const RESET_TTL_SECONDS = 60 * 60;

async function handleCreateReset(body: Record<string, unknown>, req: VercelRequest): Promise<Out> {
  await requireAdmin(req);
  const target = await loadUser(asString(body.userId) ?? "");
  if (!target) return { status: 404, json: errBody("user_not_found", "Usuário não encontrado.") };
  const token = randomBytes(32).toString("base64url");
  await kvSet(resetKey(token), target.id, { ex: RESET_TTL_SECONDS });
  return { status: 200, json: { token } };
}

async function handleResetPassword(body: Record<string, unknown>, req: VercelRequest): Promise<Out> {
  const rl = await checkRateLimit(
    rateLimitKey("reset:ip", clientIp(req)),
    RATE_LIMITS.loginByIp.limit,
    RATE_LIMITS.loginByIp.windowSeconds,
  );
  if (!rl.allowed) {
    return { status: 429, json: errBody("too_many_attempts", "Muitas tentativas — tenta de novo em alguns minutos.") };
  }
  const password = asString(body.password);
  if (!password || !isValidPassword(password)) {
    return { status: 400, json: errBody("invalid_password", "A senha precisa ter de 8 a 128 caracteres.") };
  }
  const passwordHash = await hashPassword(password);
  // GETDEL: dois usos simultâneos do mesmo link não passam os dois.
  const userId = await kvCommand<string | null>(["GETDEL", resetKey(asString(body.token) ?? "")]);
  const user = userId ? await loadUser(userId) : null;
  if (!user) {
    return { status: 400, json: errBody("invalid_reset", "Este link já foi usado ou expirou. Pede um novo ao administrador.") };
  }
  await saveUser({ ...user, passwordHash, sessionsValidAfter: new Date().toISOString() });
  return { status: 200, json: { ok: true } };
}

// --- Avisos no Discord (server/alerts.ts) ----------------------------------

async function handleAlerts(body: Record<string, unknown>, req: VercelRequest): Promise<Out> {
  const user = await requireSession(req);
  const current = await loadAlerts(user.id);
  if (body.op === "alerts-remove") {
    await removeAlerts(user.id);
    return { status: 200, json: { configured: false, news: false, rank: false, weekly: false } };
  }
  if (body.op === "alerts-save") {
    const typed = asString(body.webhook)?.trim();
    const webhook = typed || current?.webhook;
    if (!webhook || !isDiscordWebhook(webhook)) {
      return { status: 400, json: errBody("invalid_webhook", "Cola a URL de um webhook do Discord (https://discord.com/api/webhooks/…).") };
    }
    const next = {
      webhook,
      news: body.news === true,
      rank: body.rank === true,
      weekly: body.weekly === true,
      // Fica mesmo desligado: religar não repete uma semana já enviada.
      weekSent: current?.weekSent,
      newsSince: current?.news ? current.newsSince : new Date().toISOString(),
      lastRank: current?.rank ? current.lastRank : null,
    };
    if (typed && !(await sendDiscord(webhook, "Monitor Steam conectado: os avisos chegam neste canal."))) {
      return { status: 400, json: errBody("webhook_failed", "O Discord não aceitou esse webhook. Confere se ele ainda existe.") };
    }
    await saveAlerts(user.id, next);
    return { status: 200, json: { configured: true, news: next.news, rank: next.rank, weekly: next.weekly } };
  }
  return {
    status: 200,
    json: {
      configured: current !== null,
      news: current?.news ?? false,
      rank: current?.rank ?? false,
      weekly: current?.weekly ?? false,
    },
  };
}

// --- Metas pessoais (server/goals.ts) ---------------------------------------

async function handleGoals(body: Record<string, unknown>, req: VercelRequest): Promise<Out> {
  const user = await requireSession(req);
  const steamId = asString(body.steamId)?.trim() ?? "";
  if (!isValidSteamId(steamId)) {
    return { status: 400, json: errBody("invalid_steamid", "O SteamID precisa ter 17 dígitos.") };
  }
  if (body.op === "goals-save") {
    const goals = parseGoals(body.goals);
    if (!goals) return { status: 400, json: errBody("invalid_goals", "Não entendi essa meta. Confere o número.") };
    await saveGoals(user.id, steamId, goals);
    return { status: 200, json: { goals } };
  }
  return { status: 200, json: { goals: await loadGoals(user.id, steamId) } };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.status(204).json({});
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json(errBody("method_not_allowed", "Usa POST com { op, ... }."));
    return;
  }

  let body: Record<string, unknown>;
  try {
    body =
      typeof req.body === "string"
        ? (JSON.parse(req.body) as Record<string, unknown>)
        : ((req.body ?? {}) as Record<string, unknown>);
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new Error("body is not an object");
    }
  } catch {
    res.status(400).json(errBody("invalid_body", "O corpo precisa ser um JSON válido."));
    return;
  }

  if (!kvConfigured()) {
    res
      .status(503)
      .json(errBody("auth_not_configured", "O login ainda não foi configurado: o banco de contas não existe."));
    return;
  }

  const op = typeof body.op === "string" ? body.op : "";
  try {
    let out: { status: number; json: unknown; setCookie?: string };
    switch (op) {
      case "register":
        out = await handleRegister(body, req);
        break;
      case "login":
        out = await handleLogin(body, req);
        break;
      case "logout":
        out = await handleLogout(req);
        break;
      case "me":
        out = await handleMe(req);
        break;
      case "sync-profiles":
        out = await handleSyncProfiles(body, req);
        break;
      case "save-steam-key":
        out = await handleSaveSteamKey(body, req);
        break;
      case "delete-steam-key":
        out = await handleDeleteSteamKey(body, req);
        break;
      case "list-users":
        out = await handleListUsers(req);
        break;
      case "approve":
        out = await handleApproveReject(body, req, true);
        break;
      case "reject":
        out = await handleApproveReject(body, req, false);
        break;
      case "set-role":
        out = await handleSetRole(body, req);
        break;
      case "create-reset":
        out = await handleCreateReset(body, req);
        break;
      case "reset-password":
        out = await handleResetPassword(body, req);
        break;
      case "alerts-get":
      case "alerts-save":
      case "alerts-remove":
        out = await handleAlerts(body, req);
        break;
      case "goals-get":
      case "goals-save":
        out = await handleGoals(body, req);
        break;
      default:
        res
          .status(400)
          .json(
            errBody(
              "unknown_op",
              "Op desconhecida.",
            ),
          );
        return;
    }
    if (out.setCookie) res.setHeader("Set-Cookie", out.setCookie);
    res.status(out.status).json(out.json);
  } catch (e) {
    if (e instanceof AuthApiError) {
      res.status(e.status).json(errBody(e.code, e.message));
      return;
    }
    if (e instanceof KvError) {
      if (e.code === "kv_not_configured") {
        res
          .status(503)
          .json(errBody("auth_not_configured", "O login ainda não foi configurado: o banco de contas não existe."));
        return;
      }
      res.status(500).json(errBody("internal_error", "Algo deu errado. Tenta de novo."));
      return;
    }
    res.status(500).json(errBody("internal_error", "Algo deu errado. Tenta de novo."));
  }
}
