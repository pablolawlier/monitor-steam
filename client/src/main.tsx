import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App";
import { ApiError, SIGNED_OUT_EVENT, setApiBase } from "./api";
import { setupInstall } from "./install";
import "./theme.css";

// Local dev / preview against a deployed backend: build or run with
// VITE_API_BASE=https://<seu-deploy>.vercel.app — otherwise the client
// talks to /api on the same origin (the Vercel deploy).
const apiBase = import.meta.env.VITE_API_BASE as string | undefined;
if (apiBase) setApiBase(apiBase);

setupInstall();

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiError && error.code === "not_authenticated") {
        window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
      }
    },
  }),
  defaultOptions: {
    queries: {
      // Repetir um 4xx (sem chave, sem sessão) só atrasa a mensagem.
      retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
    },
  },
});

// Aba aberta durante uma publicação: o arquivo antigo não existe mais.
window.addEventListener("vite:preloadError", () => {
  const last = Number(sessionStorage.getItem("monitor-steam:reloaded") ?? 0);
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem("monitor-steam:reloaded", String(Date.now()));
  window.location.reload();
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing #root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
