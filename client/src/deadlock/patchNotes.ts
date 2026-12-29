// Separa o texto dos patches por herói. Sem rede e sem React: testado em
// patchNotes.test.ts.

import type { NewsItem } from "../../../shared/deadlock";

export interface PatchLine {
  /** Nome da habilidade, em inglês como no jogo; null quando é do herói todo. */
  ability: string | null;
  text: string;
  /** Correção de bug, e não mudança de equilíbrio. */
  fix: boolean;
}

export interface HeroPatch {
  id: string;
  url: string;
  /** Meio-dia UTC do dia do patch, para o fuso não trocar a data. */
  date: string;
  /** O fórum só entregou uma prévia do texto. */
  partial: boolean;
  lines: PatchLine[];
}

const STATS: Record<string, string> = {
  "cooldown": "recarga",
  "duration": "duração",
  "range": "alcance",
  "cast range": "alcance de uso",
  "radius": "raio",
  "damage": "dano",
  "max damage": "dano máximo",
  "bonus damage": "dano bônus",
  "bonus damage spirit scaling": "escala do dano bônus com espírito",
  "damage scaling": "escala do dano",
  "dps": "dano por segundo",
  "spirit scaling": "escala com espírito",
  "damage spirit scaling": "escala do dano com espírito",
  "heal spirit scaling": "escala da cura com espírito",
  "spirit damage": "dano espiritual",
  "spirit damage per bullet": "dano espiritual por bala",
  "spirit per boon": "espírito por boon",
  "spirit resist": "resistência a espírito",
  "spirit resist scaling": "escala da resistência a espírito",
  "spirit resistance scaling": "escala da resistência a espírito",
  "bullet damage": "dano de bala",
  "bullet damage per boon": "dano de bala por boon",
  "bullet damage growth": "crescimento do dano de bala",
  "bullet damage growth per boon": "crescimento do dano de bala por boon",
  "bullet velocity": "velocidade da bala",
  "base bullet damage": "dano de bala base",
  "base bullet resistance": "resistência a bala base",
  "base gun damage": "dano da arma base",
  "base health": "vida base",
  "base health regen": "regeneração de vida base",
  "base regen": "regeneração base",
  "health per boon": "vida por boon",
  "health per kill": "vida por abate",
  "health regen": "regeneração de vida",
  "heal": "cura",
  "heal per kill": "cura por abate",
  "heal per shot": "cura por tiro",
  "hero lifesteal": "roubo de vida contra heróis",
  "non-hero lifesteal": "roubo de vida contra não heróis",
  "lifesteal": "roubo de vida",
  "melee damage per boon": "dano corpo a corpo por boon",
  "melee resist": "resistência a corpo a corpo",
  "debuff resist": "resistência a debuff",
  "ammo": "munição",
  "alt fire ammo": "munição do tiro alternativo",
  "move speed": "velocidade de movimento",
  "sprint speed": "velocidade de sprint",
  "projectile speed": "velocidade do projétil",
  "stamina cooldown": "recarga da stamina",
  "slow": "lentidão",
  "move speed slow": "lentidão de movimento",
  "stun duration": "duração do atordoamento",
  "silence duration": "duração do silêncio",
  "burn duration": "duração da queimadura",
  "debuff duration": "duração do debuff",
  "knockup duration": "duração do arremesso",
  "explosion radius": "raio da explosão",
  "damage radius": "raio do dano",
  "channel time": "tempo de canalização",
  "time to max stacks": "tempo até o máximo de acúmulos",
  "lifetime": "tempo de vida",
};

const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function statName(raw: string): string {
  const tier = /^T[1-3]\b/.exec(raw)?.[0];
  const rest = raw.slice(tier?.length ?? 0).trim();
  const known = STATS[rest.toLowerCase()] ?? rest;
  return tier ? `${tier}${known ? ` (${known})` : ""}` : upper(known);
}

/** "Cooldown reduced from 22s to 20s" vira "Recarga: 22s → 20s". O que não
 *  segue esse formato fica como veio: adivinhar tradução erraria a regra. */
export function translateChange(text: string): string {
  const change = /^(.+?) (?:increased|reduced|decreased|improved|changed) from (.+?) to (.+)$/i.exec(text);
  if (change) {
    let [, stat = "", from = "", to = ""] = change;
    // "T3 reduced from +4m Range to +3m": a medida vem dentro do valor.
    const [, amount, measure] = /^([+-]?[\d.]+(?:%|m\/s|m|s)?) (.+)$/.exec(from) ?? [];
    if (/^T[1-3]$/.test(stat) && amount && measure && STATS[measure.toLowerCase()]) {
      stat = `${stat} ${measure}`;
      from = amount;
    }
    return `${statName(stat)}: ${from} → ${to}`;
  }
  const [, stat, way, amount, others] = /^(.+?) (increased|reduced|decreased) by ([\d.]+%?)(?: \(except for (.+)\))?$/i.exec(text) ?? [];
  if (stat && way) return `${statName(stat)}: ${way.toLowerCase() === "increased" ? "+" : "−"}${amount}${others ? ` (exceto ${others.replace(/,? and /, " e ")})` : ""}`;
  return text;
}

function patchDate(item: NewsItem): string {
  // O fórum republica patches antigos com a data errada; o título tem a certa.
  const m = /(\d\d)-(\d\d)-(\d{4})/.exec(item.title);
  return m ? `${m[3]}-${m[1]}-${m[2]}T12:00:00.000Z` : item.date;
}

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mudanças de um herói em cada patch de equilíbrio, do mais novo ao mais
 *  antigo. `names` é o elenco inteiro: o patch às vezes abrevia ("Nurse"). */
export function heroPatches(items: NewsItem[], hero: string, names: string[]): HeroPatch[] {
  const owner = (prefix: string): string | null => {
    if (names.includes(prefix)) return prefix;
    const short = names.filter((name) => name.split(" ").includes(prefix));
    return short.length === 1 ? short[0]! : null;
  };
  const mention = new RegExp(`(?<![\\p{L}\\d])${escapeRe(hero)}(?![\\p{L}\\d])`, "u");
  return items
    .filter((item) => item.kind === "balance")
    .flatMap((item): HeroPatch[] => {
      let partial = false;
      const lines: PatchLine[] = [];
      for (const row of item.text.split("\n")) {
        if (!/^[-•]\s/.test(row)) continue;
        const line = row.replace(/^[-•]\s+/, "");
        let parts = [line];
        if (/(\.\.\.|…)$/.test(row)) {
          // Prévia do fórum: tudo numa linha só, e a última mudança vem cortada.
          partial = true;
          parts = line.split(/ - (?=[A-Z][^:]{1,29}: )/).slice(0, -1);
        }
        for (const part of parts) {
          const [, prefix, body = ""] = /^([^:]{2,30}): (.+)$/.exec(part) ?? [];
          const who = prefix ? owner(prefix) : null;
          if (prefix === "Sandbox") continue; // sala de treino, não muda partida
          if (who ? who !== hero : !mention.test(part)) continue;
          const [, ability, rest] = (who && /^(.+?) - (.+)$/.exec(body)) || [];
          const text = (rest ?? (who ? body : part)).trim();
          lines.push({ ability: ability ?? null, text: translateChange(text), fix: /^(T[1-3] )?Fixed\b/.test(text) });
        }
      }
      return lines.length > 0 ? [{ id: item.id, url: item.url, date: patchDate(item), partial, lines }] : [];
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}
