// Peças comuns às três funções de `api/`. Fica fora de `api/` porque todo
// arquivo lá vira um endpoint público.

/** Tipos mínimos do runtime Node da Vercel (sem depender de @vercel/node). */
export interface VercelRequest {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function queryParam(query: VercelRequest["query"], name: string): string | null {
  const v = query?.[name];
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

/** Timeout guard so one slow upstream call can't hang the function. */
export function timeoutSignal(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

/** `AbortSignal.timeout` lança TimeoutError; um abort manual, AbortError. */
export function isTimeoutError(e: unknown): boolean {
  return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
}

/** Roda `fn` sobre os itens com no máximo `limit` chamadas simultâneas. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length) as R[];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T, i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
