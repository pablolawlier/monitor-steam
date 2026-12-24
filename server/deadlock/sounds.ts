import { timeoutSignal } from "../http.js";
import { deadlockGet } from "./client.js";

const DEADLOCK_SOUNDS_CDN = "https://assets-bucket.deadlock-api.com/assets-api-res/sounds";

// ---------------------------------------------------------------------------
// Deadlock voice lines for the animated match card (community API sounds)
//
// The sounds index (`/v1/assets/sounds`, ~18MB / 134k files) maps every
// game sound to the assets CDN; the voice-line URLs follow a fixed
// pattern verified against that index for every playable hero:
// `vo/<codename>/<codename>_select_NN.mp3` for the hero's selection
// line (the hero's signature line, 10 variants) and
// `vo/announcer/<male|female>_patron/patron_<male|female>_praise_<codename>.mp3`
// for the patron praising the hero by name. The codename comes from
// the hero asset's `class_name` (`hero_doorman` -> `doorman`). Only
// the files a card needs are checked, never the full index. Exceptions
// handled by candidate order: Sinclair's lines live under
// `magician_henry_select_NN`, and a few heroes have `_alt` variants
// instead of the plain file.
//
// The game's title theme (`music/music_title_155bpm.mp3`, 170s) rides
// along as the card's background bed, ducked under the voice lines
// client-side. Playback order (client): patron line first, then the
// hero's selection line, theme underneath the whole card.
// ---------------------------------------------------------------------------

export interface MatchCardSoundsResponse {
  heroName: string;
  /** Hero selection line ("fala principal"), direct CDN URL. */
  heroLineUrl: string | null;
  /** Which selection variant (1-10) was picked for this card. */
  heroLineVariant: number | null;
  /** "Hidden King" (Team0/Âmbar) or "Archmother" (Team1/Safira). */
  patronName: string;
  /** Patron praising the hero by name, direct CDN URL. */
  patronLineUrl: string | null;
  /** Deadlock title theme, played in the background, direct CDN URL. */
  themeUrl: string | null;
  error: string | null;
  /** Aliases (same values as heroLineUrl / patronLineUrl) for the
   *  standalone contract shorthand `{ patronUrl, heroUrl, themeUrl }`. */
  patronUrl: string | null;
  heroUrl: string | null;
}

const THEME_URL = `${DEADLOCK_SOUNDS_CDN}/music/music_title_155bpm.mp3`;

/**
 * Does this audio file exist on the CDN? HEAD first (cheap), ranged GET
 * as a fallback for servers that reject HEAD. Mirrors the original's
 * ownAudio download check (HTTP ok + audio content-type + non-trivial
 * size) without downloading the file.
 */
async function audioExists(url: string): Promise<boolean> {
  try {
    const head = await fetch(url, { method: "HEAD", signal: timeoutSignal(10000) });
    if (head.ok) {
      const type = head.headers.get("content-type") ?? "";
      return type.startsWith("audio/");
    }
    if (head.status !== 405 && head.status !== 501) return false;
  } catch {
    // fall through to the ranged GET
  }
  try {
    const res = await fetch(url, {
      headers: { range: "bytes=0-0" },
      signal: timeoutSignal(10000),
    });
    if (!res.ok && res.status !== 206) return false;
    const type = res.headers.get("content-type") ?? "";
    return type.startsWith("audio/");
  } catch {
    return false;
  }
}

export async function handleSounds(args: {
  heroId: number;
  team: string | null;
  matchId: number;
  variant: number;
}): Promise<MatchCardSoundsResponse> {
  const patron =
    args.team === "Team1"
      ? { gender: "female", name: "Archmother" }
      : { gender: "male", name: "Hidden King" };
  const fail = (heroName: string, error: string | null): MatchCardSoundsResponse => ({
    heroName,
    heroLineUrl: null,
    heroLineVariant: null,
    patronName: patron.name,
    patronLineUrl: null,
    themeUrl: THEME_URL,
    error,
    patronUrl: null,
    heroUrl: null,
  });
  try {
    const asset = (await deadlockGet(`/v1/assets/heroes/${args.heroId}`)) as {
      name?: string;
      class_name?: string;
    };
    const heroName = asset.name ?? `Herói ${args.heroId}`;
    const codename = (asset.class_name ?? "").replace(/^hero_/, "");
    if (!/^[a-z0-9_]+$/.test(codename)) {
      return fail(heroName, "Não achei as falas desse herói na API comunitária.");
    }

    // Deterministic per match (same card, same line), rotated by the
    // user's "trocar fala" offset; missing variants fall through to the
    // next one so every hero ends up with a line.
    const start = (((args.matchId % 10) + args.variant) % 10 + 10) % 10;
    const prefixes =
      codename === "magician"
        ? [`${codename}_henry_select`, `${codename}_select`]
        : [`${codename}_select`, `${codename}_henry_select`];
    let heroLineUrl: string | null = null;
    let heroLineVariant: number | null = null;
    for (let step = 0; step < 10 && !heroLineUrl; step++) {
      const index = ((start + step) % 10) + 1;
      const nn = String(index).padStart(2, "0");
      const files = [
        ...prefixes.map((prefix) => `${prefix}_${nn}`),
        ...[1, 2, 3, 4, 5].map((alt) => `${codename}_select_${nn}_alt_0${alt}`),
        `${codename}_henry_select_${nn}_a`,
      ];
      const urls = files.map((file) => `${DEADLOCK_SOUNDS_CDN}/vo/${codename}/${file}.mp3`);
      const found = await Promise.all(urls.map(audioExists));
      heroLineUrl = urls[found.indexOf(true)] ?? null;
      if (heroLineUrl) heroLineVariant = index;
    }

    let patronLineUrl: string | null = null;
    for (const file of [
      `patron_${patron.gender}_praise_${codename}`,
      `patron_${patron.gender}_praise_${codename}_alt`,
    ]) {
      const url = `${DEADLOCK_SOUNDS_CDN}/vo/announcer/${patron.gender}_patron/${file}.mp3`;
      if (await audioExists(url)) {
        patronLineUrl = url;
        break;
      }
    }

    return {
      heroName,
      heroLineUrl,
      heroLineVariant,
      patronName: patron.name,
      patronLineUrl,
      themeUrl: THEME_URL,
      error:
        heroLineUrl || patronLineUrl
          ? null
          : "Não consegui baixar as falas desse herói agora.",
      patronUrl: patronLineUrl,
      heroUrl: heroLineUrl,
    };
  } catch (e) {
    return {
      heroName: `Herói ${args.heroId}`,
      heroLineUrl: null,
      heroLineVariant: null,
      patronName: patron.name,
      patronLineUrl: null,
      themeUrl: null,
      error:
        e instanceof Error
          ? e.message
          : "Não consegui buscar as falas desse herói agora.",
      patronUrl: null,
      heroUrl: null,
    };
  }
}
