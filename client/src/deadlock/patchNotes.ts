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
  "bonus damage on hit": "dano bônus por acerto",
  "bonus damage on kill": "dano bônus por abate",
  "rejuvenator crystal drop time": "tempo de queda do cristal do Rejuvenator",
  "haunts bounty growth per minute": "crescimento da recompensa dos Haunts por minuto",
  "haunts bounty": "recompensa dos Haunts",
  "medium haunts bounty": "recompensa dos Haunts médios",
  "medium haunts bounty respawn time": "tempo para os Haunts médios voltarem",
  "hard haunts bounty respawn time": "tempo para os Haunts difíceis voltarem",
  "respawn time": "tempo para voltar",
  "haunted souls secure rate": "velocidade de garantia das Haunted Souls",
  "haunted souls secure rate when trailing": "velocidade de garantia das Haunted Souls em desvantagem",
  "heavy melee spirit damage scaling": "escala do dano espiritual do golpe pesado",
  "trooper damage against heroes": "dano dos troopers contra heróis",
  "floating health snacks respawn time": "tempo para os lanches de vida flutuantes voltarem",
  "haunts spirit resist": "resistência a espírito dos Haunts",
  "sinner's sacrifice damage per hit": "dano por golpe do Sinner's Sacrifice",
  "midboss damage": "dano do Mid-Boss",
  "shock damage": "dano do choque",
  "crackshot spirit scaling": "escala de Crackshot com espírito",
  "time to max debuff": "tempo até o debuff máximo",
  "arm time": "tempo para armar",
  "self damage": "dano em si",
  "card generation speed": "velocidade de geração de cartas",
  "burn dps spirit scaling": "escala da queimadura por segundo com espírito",
  "cycle time": "tempo entre tiros",
  "cycle rate": "tempo entre tiros",
  "spirit amp per stack": "aumento de espírito por acúmulo",
  "bonus damage to under half health targets": "dano bônus em alvos com menos de metade da vida",
  "fear buildup time": "tempo de acúmulo do medo",
  "meleeing the grenade fuse time extension": "pavio estendido ao bater na granada",
  "health": "vida",
  "health gained per minute": "vida ganha por minuto",
  "bounty": "recompensa",
  "haunts base bounty and growth": "recompensa base e crescimento dos Haunts",
  "haunts hp and damage output": "vida e dano dos Haunts",
  "move speed in tunnels": "velocidade de movimento em túneis",
  "secondary fire weapon damage and growth": "dano da arma no tiro secundário e crescimento",
  "slow duration": "duração da lentidão",
  "weapon damage": "dano da arma",
  "weapon damage reduction": "redução do dano da arma",
  "spirit power": "poder de espírito",
  "damage penalty": "penalidade de dano",
  "regen on spirit damage scaling": "escala da regeneração com dano espiritual",
  "heal on ability cast": "cura ao usar habilidade",
  "heal on ability cast boon scaling": "escala da cura ao usar habilidade por boon",
  "heal on cast": "cura ao usar",
  "post cast time": "tempo após o uso",
  "heal on hero kill": "cura por abate de herói",
  "out of combat regen": "regeneração fora de combate",
  "spirit lifesteal": "roubo de vida espiritual",
  "bullet lifesteal": "roubo de vida de bala",
  "active move speed": "velocidade de movimento quando ativo",
  "pommel hit": "Pommel Hit",
  "pommel hit disable duration": "duração da incapacitação do Pommel Hit",
  "disable duration": "duração da incapacitação",
  "spirit steal duration": "duração do roubo de espírito",
  "heavy melee cooldown": "recarga do golpe pesado",
  "heavy melee slow duration": "duração da lentidão do golpe pesado",
  "light melee knockback distance": "distância do empurrão do golpe leve",
  "cycle time between each type of brew": "tempo entre cada tipo de poção",
  "deploy time": "tempo de instalação",
  "essence bomb spirit scaling": "escala de Essence Bomb com espírito",
  "damage vs troopers": "dano contra troopers",
  "onterrupt/cancel cooldown": "recarga ao ser interrompida ou cancelada",
  "fed leeches duration on the ground": "duração das sanguessugas alimentadas no chão",
  "alt fire damage per boon": "dano do tiro alternativo por boon",
  "alt fire damage growth per boon": "crescimento do dano do tiro alternativo por boon",
  "rage damage": "dano de fúria",
  "recast duration": "tempo para reutilizar",
  "on square spirit scaling": "escala no quadrado com espírito",
  "blessed stake damage": "dano da estaca abençoada",
  "blessed stake damage boon scaling": "escala do dano da estaca abençoada por boon",
  "duration spirit scaling": "escala da duração com espírito",
  "cooldown between times you can be affected by it": "intervalo até poder ser afetado de novo",
  "speed bonus": "bônus de velocidade",
  "initial cast time for projectile": "tempo de uso inicial do projétil",
  "cooldown reduction": "redução de recarga",
  "cooldown reduction per boon": "redução de recarga por boon",
  "cooldown refund on hit from t3": "recarga devolvida por acerto no T3",
  "trail duration": "duração do rastro",
  "spirit resistance": "resistência a espírito",
  "bullet resistance": "resistência a bala",
  "leaping slash base damage": "dano base de Leaping Slash",
  "small neutrals spirit resist": "resistência a espírito dos neutros pequenos",
  "enhanced cooldown reduction": "redução de recarga aprimorada",
  "enhanced": "versão aprimorada",
  "ghoul health": "vida do ghoul",
  "starting bat count": "morcegos iniciais",
  "bounce range": "alcance do quique",
  "move cooldown": "recarga do movimento",
  "tile steps": "passos por quadrado",
  "initial radius": "raio inicial",
  "large explosion radius": "raio da explosão grande",
  "bullet return chance": "chance de devolver a bala",
  "enemy health threshold": "limite de vida do inimigo",
  "heal from heroes": "cura vinda de heróis",
  "vertical angle": "ângulo vertical",
  "regen": "regeneração",
  "targeting indicator": "indicador de alvo",
  "spirit damage on all abilities": "dano espiritual de todas as habilidades",
  "fuse timers": "pavios",
  "square height": "altura do quadrado",
  "delay for stun tiles": "atraso dos quadrados que atordoam",
  "range to grab pieces": "alcance para pegar peças",
  "health regen scaling": "escala da regeneração de vida",
  "heal on hit": "cura por acerto",
  "max health": "vida máxima",
  "bullet resist": "resistência a bala",
  "fire rate": "cadência de tiro",
  "melee damage": "dano corpo a corpo",
};

/** Frases já traduzidas, pela frase original (newsPt.ts). */
export type Phrases = Record<string, string>;

const comma = (text: string): string => text.replace(/(\d)\.(?=\d)/g, "$1,");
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
  const change = /^([^."]{2,60}?) (?:increased|reduced|decreased|improved|changed) from ("[^"]+"|[+~-]?\d.*?) to ("[^"]+"|[+~-]?\d.*)$/i.exec(text);
  if (change) {
    let [, stat = "", from = "", to = ""] = change;
    // "T3 reduced from +4m Range to +3m": a medida vem dentro do valor.
    const [, amount, measure] = /^([+-]?[\d.]+(?:%|m\/s|m|s)?) (.+)$/.exec(from) ?? [];
    if (/^T[1-3]$/.test(stat) && amount && measure && STATS[measure.toLowerCase()]) {
      stat = `${stat} ${measure}`;
      from = amount;
    }
    return `${statName(stat)}: ${comma(from)} → ${comma(to)}`;
  }
  const [, stat, way, amount, others] = /^(.+?) (increased|reduced|decreased) by ([\d.]+%?)(?: \(except for (.+)\))?$/i.exec(text) ?? [];
  if (stat && way) return `${statName(stat)}: ${way.toLowerCase() === "increased" ? "+" : "−"}${comma(amount ?? "")}${others ? ` (exceto ${others.replace(/,? and /, " e ")})` : ""}`;
  return text;
}

const PREFIXES: Record<string, string> = {
  "Crates": "Caixas",
  "Crowd Control Dealt": "Controle de grupo causado",
  "Crowd Control Received": "Controle de grupo recebido",
  "Damage Mitigated By Source": "Dano evitado por fonte",
  "Heavy Melee": "Golpe corpo a corpo pesado",
  "Note": "Observação",
  "Per Match": "Por partida",
  "Permanent Buffs": "Buffs permanentes",
  "Ranking Up": "Subir de rank",
  "Sandbox": "Sala de treino",
};

export interface PatchRow { prefix: string | null; ability: string | null; body: string }

/** "Mina: Rake - Cooldown…" em herói (ou assunto), habilidade e mudança. */
export function splitRow(row: string): PatchRow {
  const [, prefix, rest = ""] = /^([^:]{2,30}): (.+)$/.exec(row) ?? [];
  if (!prefix) return { prefix: null, ability: null, body: row.trim() };
  const [, ability, body] = /^([^"]+?) - (.+)$/.exec(rest) ?? [];
  return { prefix, ability: ability ?? null, body: (body ?? rest).trim() };
}

/** Mudanças de uma linha do texto. A prévia do fórum vem toda numa linha só
 *  e termina cortada em "...". */
export function splitLine(line: string): { bullet: string; rows: string[]; cut: boolean } {
  const bullet = /^[-•]+\s*/.exec(line)?.[0] ?? "";
  const text = line.slice(bullet.length);
  const cut = bullet !== "" && /(\.\.\.|…)$/.test(text);
  return { bullet, cut, rows: cut ? text.split(/ - (?=[A-Z][^:]{1,29}: )/) : [text] };
}

const phrase = (body: string, pt: Phrases): string => pt[body] ?? translateChange(body);

/** O texto todo em português; frase que ainda não foi traduzida fica em inglês. */
export function translateNews(text: string, pt: Phrases): string {
  return text.split("\n").map((line) => {
    const { bullet, rows } = splitLine(line);
    return bullet + rows.map((row) => {
      const { prefix, ability, body } = splitRow(row);
      return [prefix && `${PREFIXES[prefix] ?? prefix}: `, ability && `${ability} - `, phrase(body, pt)].filter(Boolean).join("");
    }).join(" - ");
  }).join("\n");
}

const TITLES: Phrases = {
  "The Broker Arrives for the Holidays...": "O Broker chega para as festas...",
  "Holiday Greetings from NYC": "Boas festas de Nova York",
  "Ranked - Beta Season 2": "Ranqueada - Beta Season 2",
  "Halloween 2026 + Gameplay Update": "Halloween 2026 + atualização de jogo",
};

/** "Minor Update - 11-29-2026" vira "Atualização menor - 29/11/2026". */
export function newsTitle(title: string): string {
  const known = TITLES[title.trim()];
  if (known) return known;
  const [, before = "", month, day, year, after = ""] = /^(.*?)(?: - )?(\d\d)-(\d\d)-(\d{4})(.*)$/.exec(title.trim()) ?? [];
  if (!month) return title;
  const kind = before || after.trim();
  const names: Phrases = {
    "": "Atualização", "Update": "Atualização", "Minor Update": "Atualização menor",
    "Gameplay Update": "Atualização de jogo", "Street Brawl Hotfix": "Correção do Street Brawl", "Hotfix": "Correção rápida",
  };
  return `${names[kind] ?? kind} - ${day}/${month}/${year}`;
}

function patchDate(item: NewsItem): string {
  // O fórum republica patches antigos com a data errada; o título tem a certa.
  const m = /(\d\d)-(\d\d)-(\d{4})/.exec(item.title);
  return m ? `${m[3]}-${m[1]}-${m[2]}T12:00:00.000Z` : item.date;
}

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mudanças de um herói em cada patch de equilíbrio, do mais novo ao mais
 *  antigo. `names` é o elenco inteiro: o patch às vezes abrevia ("Nurse"). */
export function heroPatches(items: NewsItem[], hero: string, names: string[], pt: Phrases = {}): HeroPatch[] {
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
      for (const line of item.text.split("\n")) {
        const { bullet, rows, cut } = splitLine(line);
        if (!bullet) continue;
        if (cut) partial = true;
        for (const row of cut ? rows.slice(0, -1) : rows) {
          const { prefix, ability, body } = splitRow(row);
          const who = prefix ? owner(prefix) : null;
          if (prefix === "Sandbox") continue; // sala de treino, não muda partida
          if (who ? who !== hero : !mention.test(row)) continue;
          lines.push({
            ability: who ? ability : null,
            text: who ? phrase(body, pt) : translateNews(row, pt),
            fix: /^(T[1-3] )?Fixed\b/.test(body),
          });
        }
      }
      return lines.length > 0 ? [{ id: item.id, url: item.url, date: patchDate(item), partial, lines }] : [];
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}
