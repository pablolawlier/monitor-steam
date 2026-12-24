// Rotas do app: caminho + parâmetros na URL, sem dependência.

import { useMemo, useSyncExternalStore, type AnchorHTMLAttributes } from "react";

const CHANGE = "monitor-steam:navigate";

function subscribe(listener: () => void): () => void {
  window.addEventListener("popstate", listener);
  window.addEventListener(CHANGE, listener);
  return () => {
    window.removeEventListener("popstate", listener);
    window.removeEventListener(CHANGE, listener);
  };
}

export interface Route {
  /** Partes do caminho: "/deadlock/herois/haze" → ["deadlock","herois","haze"]. */
  parts: string[];
  path: string;
  params: URLSearchParams;
}

export function useRoute(): Route {
  const url = useSyncExternalStore(subscribe, () => location.pathname + location.search);
  return useMemo(() => {
    const [path = "/", search = ""] = url.split("?");
    return { path, parts: path.split("/").filter(Boolean), params: new URLSearchParams(search) };
  }, [url]);
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  const samePath = new URL(to, location.href).pathname === location.pathname;
  history[options.replace ? "replaceState" : "pushState"](null, "", to);
  window.dispatchEvent(new Event(CHANGE));
  if (!samePath) window.scrollTo({ top: 0 });
}

/** Muda parâmetros da URL atual; null ou "" remove. */
export function setParams(
  changes: Record<string, string | null>,
  options: { replace?: boolean } = { replace: true },
): void {
  const params = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const search = params.toString();
  navigate(location.pathname + (search ? `?${search}` : ""), options);
}

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        // Ctrl/meio-clique continuam abrindo outra aba.
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    />
  );
}

/** "Mo & Krill" → "mo-krill" */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
