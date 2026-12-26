// Monitor Steam — perfis Steam salvos neste navegador, separados por conta.
//
// O servidor é a fonte da lista de perfis; o navegador guarda por conta a
// chave da Steam e as mudanças ainda não sincronizadas. Desde 26/12/2026
// a chave também pode viver guardada na conta (criptografada no servidor,
// `hasStoredKey`): nesse caso ela vale em qualquer aparelho, e a cópia
// do navegador continua funcionando como antes.

import type { SteamProfileRef } from "./auth";

export interface SteamUser {
  id: string;
  name: string;
  steamId: string;
  apiKey?: string;
  /** True quando a conta tem uma chave guardada para este perfil. */
  hasStoredKey?: boolean;
}

export interface StoredProfiles {
  users: SteamUser[];
  activeId: string | null;
  /** True enquanto o servidor não confirmou a última mudança. */
  dirty: boolean;
}

/** Mesmo limite do `sync-profiles` no servidor (api/auth.ts). */
export const MAX_PROFILES = 20;

const USERS_KEY = "monitor-steam:users";
const ACTIVE_USER_KEY = "monitor-steam:active-user";
const accountKey = (accountId: string): string => `${USERS_KEY}:${accountId}`;

function validUsers(value: unknown): SteamUser[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (u): u is SteamUser =>
      typeof u === "object" &&
      u !== null &&
      typeof (u as SteamUser).steamId === "string" &&
      typeof (u as SteamUser).name === "string" &&
      typeof (u as SteamUser).id === "string",
  );
}

export function loadProfiles(accountId: string): StoredProfiles | null {
  try {
    const raw = localStorage.getItem(accountKey(accountId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProfiles> | null;
    const users = validUsers(parsed?.users);
    if (users.length === 0) return null;
    return {
      users,
      activeId: typeof parsed?.activeId === "string" ? parsed.activeId : null,
      dirty: parsed?.dirty === true,
    };
  } catch {
    return null;
  }
}

export function saveProfiles(accountId: string, stored: StoredProfiles): void {
  try {
    localStorage.setItem(accountKey(accountId), JSON.stringify(stored));
  } catch {
    // storage cheio/bloqueado: a lista vive só nesta sessão
  }
}

/** Ao sair: apaga as chaves da Steam. A lista só fica (sem chaves) se ainda
 *  houver mudança que o servidor não recebeu. */
export function forgetProfiles(accountId: string): void {
  const stored = loadProfiles(accountId);
  if (stored?.dirty) {
    const users = stored.users.map(({ id, name, steamId }) => ({ id, name, steamId }));
    saveProfiles(accountId, { ...stored, users });
    return;
  }
  try {
    localStorage.removeItem(accountKey(accountId));
  } catch {
    // storage bloqueado: não há o que apagar
  }
}

/** Lista antiga, de quando o navegador não separava contas. */
export function loadLegacyProfiles(): StoredProfiles | null {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    const users = raw ? validUsers(JSON.parse(raw)) : [];
    if (users.length === 0) return null;
    return { users, activeId: localStorage.getItem(ACTIVE_USER_KEY), dirty: true };
  } catch {
    return null;
  }
}

export function clearLegacyProfiles(): void {
  try {
    localStorage.removeItem(USERS_KEY);
    localStorage.removeItem(ACTIVE_USER_KEY);
  } catch {
    // storage bloqueado
  }
}

/**
 * Lista da conta logada. A do servidor manda: perfil removido em outro
 * aparelho não volta. Só mudanças locais pendentes (`dirty`) entram na
 * união. A chave da Steam vem do navegador; `hasStoredKey` vem do
 * servidor (diz se há uma chave guardada na conta para o perfil).
 */
export function mergeProfiles(
  server: { profiles: SteamProfileRef[]; activeId: string | null },
  local: StoredProfiles | null,
  seed: SteamUser,
): { users: SteamUser[]; activeId: string } {
  const users: SteamUser[] = [];
  const add = (u: SteamUser): void => {
    if (!users.some((other) => other.steamId === u.steamId)) users.push(u);
  };
  for (const p of server.profiles) {
    const apiKey = local?.users.find((u) => u.steamId === p.steamId)?.apiKey;
    add({
      id: p.id,
      name: p.name,
      steamId: p.steamId,
      ...(apiKey ? { apiKey } : {}),
      ...(p.hasStoredKey ? { hasStoredKey: true } : {}),
    });
  }
  if (local && (local.dirty || users.length === 0)) local.users.forEach(add);
  if (users.length === 0) users.push(seed);

  const wanted = local?.dirty ? [local.activeId, server.activeId] : [server.activeId, local?.activeId];
  const activeId = wanted.find((id) => id && users.some((u) => u.id === id));
  return { users, activeId: activeId ?? users[0]?.id ?? seed.id };
}
