// Monitor Steam — cliente do Upstash Redis via REST API (sem dependências).
//
// O armazenamento de autenticação é um Redis Upstash criado pelo
// Marketplace da Vercel (o antigo "Vercel KV" foi descontinuado em
// dez/2024; projetos novos usam a integração Upstash). A integração cria
// sozinha as variáveis de ambiente no projeto:
//
//   KV_REST_API_URL / KV_REST_API_TOKEN   (nomes que o Marketplace usa)
//   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (nomes do Upstash)
//
// Este cliente aceita os dois pares (KV_* primeiro, UPSTASH_* como
// fallback) e fala com o Redis por HTTPS puro (`fetch`), sem SDK e sem
// conexão TCP — o único jeito que funciona bem em Serverless Functions.
//
// Formato da API REST do Upstash (ver docs/AUTH-ARCHITECTURE.md):
//   POST <url>            body ["COMANDO", "arg1", ...]  -> { "result": ... }
//   POST <url>/pipeline   body [["CMD", ...], ...]       -> [{ "result": ... }]
// Erro: { "error": "..." } (HTTP 4xx). Auth: Authorization: Bearer <token>.
//
// Convenção do projeto: zero dependências de runtime em api/ — igual a
// api/steam.ts e api/deadlock.ts, que usam só fetch nativo.

export class KvError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "KvError";
    this.code = code;
  }
}

/** Configuração lida das variáveis de ambiente (nunca logar o token). */
export interface KvConfig {
  url: string;
  token: string;
}

export function kvConfig(): KvConfig | null {
  const url =
    process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
  const token =
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

/** True quando o Redis de autenticação está configurado. */
export function kvConfigured(): boolean {
  return kvConfig() !== null;
}

function kvTimeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

interface UpstashSingleResponse {
  result?: unknown;
  error?: string;
}

interface UpstashPipelineEntry {
  result?: unknown;
  error?: string;
}

/**
 * Executa um comando Redis. Argumentos são convertidos para string.
 * Devolve o campo `result` da resposta. Lança KvError quando o Redis
 * não está configurado, quando a rede falha ou quando o Upstash
 * responde com `error`.
 */
export async function kvCommand<T = unknown>(
  command: (string | number)[],
): Promise<T> {
  const cfg = kvConfig();
  if (!cfg) {
    throw new KvError(
      "kv_not_configured",
      "Banco de autenticação não configurado (falta KV_REST_API_URL / KV_REST_API_TOKEN).",
    );
  }
  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command.map((a) => String(a))),
      signal: kvTimeoutSignal(8000),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") {
      throw new KvError("kv_timeout", "Banco de autenticação demorou demais.");
    }
    throw new KvError("kv_error", "Não consegui falar com o banco de autenticação.");
  }
  let data: UpstashSingleResponse;
  try {
    data = (await res.json()) as UpstashSingleResponse;
  } catch {
    throw new KvError("kv_error", "Resposta inválida do banco de autenticação.");
  }
  if (!res.ok || typeof data.error === "string") {
    throw new KvError("kv_error", "Banco de autenticação recusou o comando.");
  }
  return data.result as T;
}

/**
 * Executa vários comandos numa só viagem (POST /pipeline). A resposta
 * vem na mesma ordem dos comandos. NÃO é atômico: comandos de outros
 * clientes podem intercalar — nunca usar pipeline para sequências que
 * precisam ser atômicas (para isso existe SET NX / INCR, que são
 * atômicos por si só). Cada entrada pode falhar sozinha: entradas com
 * `error` viram KvError na posição correspondente.
 */
export async function kvPipeline(
  commands: (string | number)[][],
): Promise<unknown[]> {
  const cfg = kvConfig();
  if (!cfg) {
    throw new KvError(
      "kv_not_configured",
      "Banco de autenticação não configurado (falta KV_REST_API_URL / KV_REST_API_TOKEN).",
    );
  }
  let res: Response;
  try {
    res = await fetch(`${cfg.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands.map((c) => c.map((a) => String(a)))),
      signal: kvTimeoutSignal(8000),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") {
      throw new KvError("kv_timeout", "Banco de autenticação demorou demais.");
    }
    throw new KvError("kv_error", "Não consegui falar com o banco de autenticação.");
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new KvError("kv_error", "Resposta inválida do banco de autenticação.");
  }
  if (!res.ok || !Array.isArray(data)) {
    throw new KvError("kv_error", "Banco de autenticação recusou o pipeline.");
  }
  return (data as UpstashPipelineEntry[]).map((entry) => {
    if (typeof entry.error === "string") {
      throw new KvError("kv_error", "Banco de autenticação recusou um comando.");
    }
    return entry.result;
  });
}

// ---------------------------------------------------------------------------
// Atalhos tipados (só os comandos que a autenticação usa)
// ---------------------------------------------------------------------------

export async function kvGet(key: string): Promise<string | null> {
  return kvCommand<string | null>(["GET", key]);
}

export async function kvSet(
  key: string,
  value: string,
  opts?: { ex?: number; nx?: boolean },
): Promise<string | null> {
  const args: (string | number)[] = ["SET", key, value];
  if (opts?.ex !== undefined) args.push("EX", opts.ex);
  if (opts?.nx) args.push("NX");
  return kvCommand<string | null>(args);
}

export async function kvDel(...keys: string[]): Promise<number> {
  if (keys.length === 0) return 0;
  return kvCommand<number>(["DEL", ...keys]);
}

/** Incrementa um contador e devolve o novo valor (atômico). */
export async function kvIncr(key: string): Promise<number> {
  return kvCommand<number>(["INCR", key]);
}

export async function kvExpire(key: string, seconds: number): Promise<number> {
  return kvCommand<number>(["EXPIRE", key, seconds]);
}

export async function kvSAdd(key: string, ...members: string[]): Promise<number> {
  return kvCommand<number>(["SADD", key, ...members]);
}

export async function kvSMembers(key: string): Promise<string[]> {
  return kvCommand<string[]>(["SMEMBERS", key]);
}

export async function kvSCard(key: string): Promise<number> {
  return kvCommand<number>(["SCARD", key]);
}

/** Lê várias chaves de uma vez (um comando, sem pipeline). */
export async function kvMGet(...keys: string[]): Promise<(string | null)[]> {
  if (keys.length === 0) return [];
  return kvCommand<(string | null)[]>(["MGET", ...keys]);
}
