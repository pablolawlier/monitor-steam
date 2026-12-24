// Novidades oficiais: fórum do Deadlock + notícias da Steam.

import { remember } from "../responseCache.js";
import { deadlockGet, rowsOf } from "./client.js";

export interface NewsItem {
  id: string;
  title: string;
  date: string;
  url: string;
  source: "forum" | "steam";
  /** `balance` = atualização de jogo; `news` = evento, correção, anúncio. */
  kind: "balance" | "news";
  /** Texto puro: o HTML de origem nunca chega ao navegador. */
  text: string;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|li)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, code: string) => {
      const n = parseInt(code, hex ? 16 : 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/•\s+/g, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isBalance(title: string): boolean {
  if (/hotfix|brawl/i.test(title)) return false;
  return /minor update|gameplay update|^\d\d-\d\d-\d{4}( update)?$/i.test(title);
}

/** Últimas 20, mais recentes primeiro. */
export function fetchNews(): Promise<NewsItem[]> {
  return remember("news", 30 * 60, async () => {
    const items = rowsOf(await deadlockGet("/v2/patches")).flatMap((r): NewsItem[] => {
      const url = String(r.link ?? "");
      const date = new Date(String(r.pub_date ?? ""));
      const title = htmlToText(String(r.title ?? ""));
      if (!title || !/^https:\/\//.test(url) || Number.isNaN(date.getTime())) return [];
      return [{
        id: url,
        title,
        date: date.toISOString(),
        url,
        source: r.source === "forum" ? "forum" : "steam",
        kind: isBalance(title) ? "balance" : "news",
        text: htmlToText(String(r.content ?? "")).slice(0, 12000),
      }];
    });
    if (items.length === 0) throw new Error("A API comunitária não devolveu novidades agora.");
    return items.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 20);
  });
}
