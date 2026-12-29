// Monitor Steam — chave da API da Steam guardada por usuário (servidor).
//
// Cada conta pode guardar UMA chave por perfil Steam, criptografada com
// AES-256-GCM, para valer em qualquer aparelho depois do login — sem
// colar a chave de novo em cada dispositivo. A chave NUNCA fica em
// texto aberto no Redis, NUNCA vai para o cliente e NUNCA aparece em
// log ou em resposta: o cliente só recebe `hasStoredKey: boolean`.
//
// Formato guardado (versionado): `v1:<iv base64url>:<ciphertext+tag base64url>`
//   - IV aleatório de 16 bytes por chave (nunca reutilizado).
//   - A chave de criptografia é SHA-256 do segredo em
//     `process.env.STEAM_KEY_ENCRYPTION_SECRET` (ver docs/AUTH-ARCHITECTURE.md).
//     O segredo deve ser aleatório (32 bytes, base64) e viver só como
//     variável de ambiente no Vercel — nunca em código, arquivo ou commit.
//   - Sem o segredo, o armazenamento fica desabilitado: salvar responde
//     `503 key_storage_not_configured` e o comportamento antigo (chave só
//     no localStorage de cada navegador) continua valendo.
//   - Se o segredo for perdido/trocado, as chaves guardadas viram lixo
//     indecifrável (o load devolve null) e cada usuário cola a chave de
//     novo, uma vez.
//
// Chave no Redis (mesma base do login, prefixo msauth:):
//   `msauth:steamkey:<accountId>:<steamId>`
//
// Resolução (ver api/steam.ts): apiKey explícita no corpo → chave
// guardada da conta da sessão para aquele steamId → STEAM_API_KEY →
// qualquer outra chave guardada da mesma conta (amigos, nome vanity).
// A busca é sempre restrita à conta logada: uma conta NUNCA usa a chave
// guardada de outra.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { profilesKey, type SyncedProfiles } from "./authlib.js";
import { kvDel, kvGet, kvMGet, kvSet } from "./kv.js";
import { timeoutSignal } from "./http.js";

/** Uma chave da Steam tem 32 caracteres hexadecimais. */
export function isValidSteamApiKey(key: string): boolean {
  return /^[0-9a-fA-F]{32}$/.test(key);
}

export class SteamKeyError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SteamKeyError";
    this.code = code;
  }
}

/** Segredo de criptografia (nunca logar o valor). */
export function steamKeySecret(): string | null {
  const raw = process.env.STEAM_KEY_ENCRYPTION_SECRET?.trim();
  return raw && raw !== "" ? raw : null;
}

/** True quando dá para guardar chaves (segredo configurado). */
export function steamKeysConfigured(): boolean {
  return steamKeySecret() !== null;
}

/** Deriva a chave AES-256 do segredo (qualquer string vira 32 bytes). */
function encryptionKey(secret: string): Buffer {
  return createHash("sha256").update(secret, "utf8").digest();
}

const FORMAT_VERSION = "v1";
const IV_BYTES = 16;

/**
 * Criptografa a chave da Steam. Função pura (segredo como parâmetro)
 * para ser testável sem variável de ambiente.
 */
export function encryptSteamKey(apiKey: string, secret: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Tag grudada no fim do ciphertext: um só campo para guardar.
  const packed = Buffer.concat([ciphertext, tag]);
  return [FORMAT_VERSION, iv.toString("base64url"), packed.toString("base64url")].join(":");
}

/**
 * Descriptografa. Devolve null para qualquer problema (formato, versão,
 * segredo errado, dado adulterado) — nunca lança.
 */
export function decryptSteamKey(stored: string, secret: string): string | null {
  try {
    const parts = stored.split(":");
    if (parts.length !== 3 || parts[0] !== FORMAT_VERSION) return null;
    const iv = Buffer.from(parts[1] ?? "", "base64url");
    const packed = Buffer.from(parts[2] ?? "", "base64url");
    if (iv.length !== IV_BYTES || packed.length <= 16) return null;
    const ciphertext = packed.subarray(0, packed.length - 16);
    const tag = packed.subarray(packed.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(secret), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    // O GCM já garante a integridade (tag); aqui só vale o formato.
    return isValidSteamApiKey(plain) ? plain : null;
  } catch {
    return null;
  }
}

/**
 * Ordem de resolução da chave (função pura, testável):
 * explícita no corpo → guardada para o perfil → env do servidor.
 */
export function pickSteamApiKey(
  explicit: string | null,
  stored: string | null,
  env: string | null,
): string | null {
  if (explicit && explicit.trim() !== "") return explicit.trim();
  if (stored && stored.trim() !== "") return stored.trim();
  if (env && env.trim() !== "") return env.trim();
  return null;
}

// ---------------------------------------------------------------------------
// Persistência no Redis (uma chave por perfil Steam da conta)
// ---------------------------------------------------------------------------

export function steamKeyRedisKey(accountId: string, steamId: string): string {
  return `msauth:steamkey:${accountId}:${steamId}`;
}

/** Guarda a chave criptografada. Lança SteamKeyError sem segredo. */
export async function saveStoredSteamKey(
  accountId: string,
  steamId: string,
  apiKey: string,
): Promise<void> {
  const secret = steamKeySecret();
  if (!secret) {
    throw new SteamKeyError(
      "key_storage_not_configured",
      "O servidor não está configurado para guardar chaves da Steam.",
    );
  }
  await kvSet(steamKeyRedisKey(accountId, steamId), encryptSteamKey(apiKey, secret));
}

/**
 * Lê e descriptografa a chave guardada. Null quando não há chave, o
 * segredo sumiu ou o valor não descriptografa (nunca lança).
 */
export async function loadStoredSteamKey(
  accountId: string,
  steamId: string,
): Promise<string | null> {
  const secret = steamKeySecret();
  if (!secret) return null;
  let stored: string | null;
  try {
    stored = await kvGet(steamKeyRedisKey(accountId, steamId));
  } catch {
    return null;
  }
  if (!stored) return null;
  return decryptSteamKey(stored, secret);
}

/**
 * Qualquer chave guardada da conta, a do perfil ativo primeiro: serve
 * para o que não tem chave própria (amigo da Steam, nome vanity). Null
 * quando a conta não tem nenhuma (nunca lança).
 */
export async function loadAccountSteamKey(accountId: string): Promise<string | null> {
  const secret = steamKeySecret();
  if (!secret) return null;
  try {
    const raw = await kvGet(profilesKey(accountId));
    if (!raw) return null;
    const { profiles, activeId } = JSON.parse(raw) as SyncedProfiles;
    const ordered = [...profiles].sort(
      (a, b) => Number(b.id === activeId) - Number(a.id === activeId),
    );
    const stored = await kvMGet(...ordered.map((p) => steamKeyRedisKey(accountId, p.steamId)));
    for (const value of stored) {
      const key = value ? decryptSteamKey(value, secret) : null;
      if (key) return key;
    }
    return null;
  } catch {
    return null;
  }
}

/** Só presença (sem descriptografar): para o `hasStoredKey` do `me`. */
export async function hasStoredSteamKey(
  accountId: string,
  steamId: string,
): Promise<boolean> {
  try {
    return (await kvGet(steamKeyRedisKey(accountId, steamId))) !== null;
  } catch {
    return false;
  }
}

/** Remove a chave guardada do perfil (idempotente). */
export async function deleteStoredSteamKey(
  accountId: string,
  steamId: string,
): Promise<void> {
  await kvDel(steamKeyRedisKey(accountId, steamId));
}

// ---------------------------------------------------------------------------
// Verificação contra a Steam (antes de guardar)
// ---------------------------------------------------------------------------

const STEAM_API = "https://api.steampowered.com";

export type SteamKeyCheck = "valid" | "invalid" | "unavailable";

/**
 * Verifica a chave com uma chamada barata (GetPlayerSummaries do
 * próprio perfil): "valid" quando a Steam aceita, "invalid" quando
 * responde 401/403 ou o perfil não aparece, "unavailable" quando a
 * Steam não responde (rede/timeout) — nesse caso não dá para afirmar
 * que a chave é inválida, então quem chama decide.
 */
export async function verifySteamKey(
  apiKey: string,
  steamId: string,
): Promise<SteamKeyCheck> {
  let res: Response;
  try {
    const qs = new URLSearchParams({ key: apiKey, steamids: steamId }).toString();
    res = await fetch(`${STEAM_API}/ISteamUser/GetPlayerSummaries/v2/?${qs}`, {
      signal: timeoutSignal(15000),
    });
  } catch {
    return "unavailable";
  }
  if (res.status === 401 || res.status === 403) return "invalid";
  if (!res.ok) return "unavailable";
  try {
    const json = (await res.json()) as {
      response?: { players?: { steamid?: string }[] };
    };
    const players = json.response?.players ?? [];
    return players.some((p) => p.steamid === steamId) ? "valid" : "invalid";
  } catch {
    return "unavailable";
  }
}
