import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App";
import { setApiBase } from "./api";
import "./theme.css";

// Local dev / preview against a deployed backend: build or run with
// VITE_API_BASE=https://<seu-deploy>.vercel.app — otherwise the client
// talks to /api on the same origin (the Vercel deploy).
const apiBase = import.meta.env.VITE_API_BASE as string | undefined;
if (apiBase) setApiBase(apiBase);

const queryClient = new QueryClient();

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
