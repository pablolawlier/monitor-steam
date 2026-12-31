// Avisos no Discord: novidade do jogo e mudança de rank. Enviados pelo cron
// diário (api/cron.ts); cada conta liga e desliga os seus.

import { timeoutSignal } from "./http.js";
import { kvDel, kvGet, kvSet } from "./kv.js";

export interface AlertSettings {
  /** Segredo: quem tem a URL posta no canal. Nunca volta ao navegador. */
  webhook: string;
  news: boolean;
  rank: boolean;
  /** Resumo da semana. Ausente em quem salvou os avisos antes de ele existir. */
  weekly?: boolean;
  /** Segunda-feira da última semana já resumida. */
  weekSent?: string;
  /** Última novidade já avisada (ISO). */
  newsSince: string;
  lastRank: { steamId: string; badge: number } | null;
}

const alertsKey = (userId: string): string => `msauth:alerts:${userId}`;

/** Só webhooks do Discord: o servidor nunca chama um endereço qualquer. */
export function isDiscordWebhook(url: string): boolean {
  return /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,22}\/[\w-]{40,120}$/.test(url);
}

export async function loadAlerts(userId: string): Promise<AlertSettings | null> {
  const raw = await kvGet(alertsKey(userId));
  return raw ? (JSON.parse(raw) as AlertSettings) : null;
}

export async function saveAlerts(userId: string, settings: AlertSettings): Promise<void> {
  await kvSet(alertsKey(userId), JSON.stringify(settings));
}

export async function removeAlerts(userId: string): Promise<void> {
  await kvDel(alertsKey(userId));
}

export async function sendDiscord(webhook: string, content: string): Promise<boolean> {
  if (!isDiscordWebhook(webhook)) return false;
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // Nenhum texto externo pode marcar @everyone.
      body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }),
      redirect: "error",
      signal: timeoutSignal(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
