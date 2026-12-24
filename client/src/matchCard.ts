// Animated match card renderer: draws one Deadlock match (and only the
// match) onto a canvas over a ~9.2s timeline — hero art with a slow
// zoom, hero name, result, then the K/D/A counters one at a time, each
// with its own effect that grows with the number: kills splatter blood
// that accumulates and drips, deaths crack and crumble the counter
// with falling debris, and assists release glowing spirit souls (the
// souls Deadlock pays out for helping on a kill) that spiral up and
// orbit the assists counter. Stat chips stagger in last. The same
// frame function drives the in-page looping preview, the recorded
// video (WebCodecs + mp4-muxer where supported, MediaRecorder as a
// fallback) and the PNG of the final frame. Images come from direct
// CDN URLs (Steam CDN and the Deadlock assets CDN, both with
// Access-Control-Allow-Origin: *), loaded with
// crossOrigin="anonymous", so the canvas stays untainted.
//
// Sound: the match patron's praise line (which names the hero)
// opens the card as the hero name lands, and the hero's selection
// line follows it, with the game's title theme playing in the
// background throughout, ducked under the voice lines — all from
// the community Deadlock API, streamed straight from its CDN.
// Animation and sound are one playback: the sounds are fetched and
// decoded up front (prepareMatchCardSounds) so starting, resetting
// or looping the card restarts both together on the same beat.
// The recorded video mixes the same schedule in with WebAudio and
// holds the finished frame until the last line finishes.

import { ArrayBufferTarget, Muxer } from "mp4-muxer";

export type MatchCardFormat = "retrato" | "story";

export const MATCH_CARD_SIZES: Record<MatchCardFormat, { w: number; h: number; label: string }> = {
  retrato: { w: 1080, h: 1350, label: "Retrato 4:5" },
  story: { w: 1080, h: 1920, label: "Story 9:16" },
};

/** Length of the animation itself; the last frame is the finished card. */
export const MATCH_CARD_DURATION_MS = 9200;
/** Preview loop period: animation plus a hold on the finished card. */
export const MATCH_CARD_LOOP_MS = 11400;

/** Sounds for one card; any may be missing (the rest still plays). */
export interface MatchCardSounds {
  /** Patron praise line naming the hero, played first. */
  patronLineUrl: string | null;
  /** Hero selection line, played right after the patron. */
  heroLineUrl: string | null;
  /** Game title theme, the background bed under the whole card. */
  themeUrl: string | null;
}

/** When the first voice line starts, as the hero name slides in. */
export const FIRST_LINE_AT_MS = 350;
/** Breathing room between the patron's line and the hero's reply. */
export const LINE_GAP_MS = 250;

export interface MatchCardChip {
  label: string;
  value: number;
  /** "count" groups thousands (76.207); "kda" shows two decimals (9,80). */
  format: "count" | "kda";
}

export interface MatchCardData {
  /** Top line, e.g. "MELHOR PARTIDA · DEADLOCK". */
  kicker: string;
  heroName: string;
  personaName: string;
  avatarUrl: string | null;
  /** Hero portrait art (icon_hero_card), the full-bleed background. */
  artUrl: string | null;
  /** Fallback background (Deadlock poster) when the hero has no art. */
  backgroundUrl: string | null;
  won: boolean | null;
  /** "20/10/2026 · 38min 12s · Archmother · Safira" */
  metaLine: string;
  kills: number;
  deaths: number;
  assists: number;
  chips: MatchCardChip[];
  footer: string;
}

export interface PreparedMatchCard {
  data: MatchCardData;
  art: HTMLImageElement | null;
  avatar: HTMLImageElement | null;
}

const BG = "#0b1220";
const ACCENT = "#66c0f4";
const ACCENT2 = "#a4d007";
const AMBER = "#e8b34b";
const RED = "#e5484d";
const BLOOD = "#c1121f";
const BLOOD_DARK = "#780000";
const SOUL = "#45e0b8";
const SOUL_CORE = "#eafff8";
const CHIP_BG = "rgba(19,28,46,0.85)";
const TEXT = "#f2f7fc";
const DIM = "#a9bdd4";

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const cached = imageCache.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, promise);
  return promise;
}

export async function prepareMatchCard(data: MatchCardData): Promise<PreparedMatchCard> {
  try {
    await document.fonts.ready;
  } catch {
    // fall back to system fonts
  }
  const [art, background, avatar] = await Promise.all([
    loadImage(data.artUrl),
    loadImage(data.backgroundUrl),
    loadImage(data.avatarUrl),
  ]);
  return { data, art: art ?? background, avatar };
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Progress of a segment [start, start+duration] at time t, eased. */
function segment(t: number, start: number, duration: number): number {
  const p = clamp01((t - start) / duration);
  return 1 - Math.pow(1 - p, 3);
}

function segmentBack(t: number, start: number, duration: number): number {
  const p = clamp01((t - start) / duration);
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Largest font size (from `start` down) whose text fits `maxWidth`. */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  start: number,
  font: (size: number) => string,
): number {
  let size = start;
  ctx.font = font(size);
  while (size > 28 && ctx.measureText(text).width > maxWidth) {
    size -= 4;
    ctx.font = font(size);
  }
  return size;
}

function formatChipValue(chip: MatchCardChip, progress: number): string {
  const value = chip.value * progress;
  if (chip.format === "kda") {
    return value.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return Math.round(value).toLocaleString("pt-BR");
}

/** Deterministic pseudo-random in [0, 1) from an integer seed. */
function rand(seed: number): number {
  let x = (seed * 2654435761) >>> 0;
  x ^= x >> 13;
  x = (x * 1274126177) >>> 0;
  x ^= x >> 16;
  return (x >>> 0) / 4294967296;
}

interface CounterPhase {
  start: number;
  duration: number;
}

/**
 * K/D/A phases run one at a time so each effect gets its moment:
 * kills, then deaths, then assists, then the stat chips.
 */
const KILLS_PHASE: CounterPhase = { start: 2000, duration: 1600 };
const DEATHS_PHASE: CounterPhase = { start: 3750, duration: 1400 };
const ASSISTS_PHASE: CounterPhase = { start: 5300, duration: 1400 };
const KDA_PHASES: CounterPhase[] = [KILLS_PHASE, DEATHS_PHASE, ASSISTS_PHASE];

interface CounterState {
  /** Integer currently displayed (ticks up one by one). */
  shown: number;
  /** 0..1 through this counter's phase. */
  progress: number;
  /** Ms since the most recent tick, or null before the first. */
  lastTickAge: number | null;
  active: boolean;
  done: boolean;
}

function counterState(t: number, phase: CounterPhase, value: number): CounterState {
  const progress = clamp01((t - phase.start) / phase.duration);
  const shown = value <= 0 ? 0 : Math.min(value, Math.floor(progress * value));
  const lastTickAge =
    shown > 0 && value > 0 ? t - (phase.start + (phase.duration * shown) / value) : null;
  return {
    shown,
    progress,
    lastTickAge,
    active: t >= phase.start && t < phase.start + phase.duration,
    done: progress >= 1,
  };
}

/** Time at which tick `i` (1-based) of a counter lands. */
function tickTime(phase: CounterPhase, value: number, i: number): number {
  return phase.start + (phase.duration * i) / Math.max(1, value);
}

/** Geometry of one K/D/A slot, for centering numbers and effects. */
interface KdaSlot {
  cx: number;
  /** Vertical center of the digits. */
  cy: number;
  baseline: number;
  width: number;
  size: number;
}

/**
 * Blood behind/foreground of the kills counter. Every tick leaves a
 * persistent splat (more kills = a wider, denser, drippier mess) and
 * throws fresh droplets that arc and fall.
 */
function drawBlood(
  ctx: CanvasRenderingContext2D,
  t: number,
  slot: KdaSlot,
  value: number,
  state: CounterState,
  foreground: boolean,
) {
  if (state.shown <= 0) return;
  const spread = 55 + Math.min(value, 30) * 5;
  ctx.save();
  for (let i = 1; i <= state.shown; i++) {
    const age = t - tickTime(KILLS_PHASE, value, i);
    if (age < 0) continue;
    const a1 = rand(i * 31 + 7);
    const a2 = rand(i * 57 + 13);
    const a3 = rand(i * 91 + 29);
    if (!foreground) {
      // Persistent splat: an irregular blob that settles in.
      const grow = clamp01(age / 260);
      const sx = slot.cx + (a1 - 0.5) * 1.7 * spread;
      const sy = slot.cy + (a2 - 0.5) * slot.size * 1.15;
      const r = (14 + a3 * 40) * (0.4 + 0.6 * grow);
      ctx.globalAlpha = 0.72 * grow;
      ctx.fillStyle = i % 3 === 0 ? BLOOD_DARK : i % 3 === 1 ? BLOOD : RED;
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2;
        const rr = r * (0.55 + rand(i * 131 + k * 17) * 0.75);
        const px = sx + Math.cos(ang) * rr;
        const py = sy + Math.sin(ang) * rr * 0.78;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      // Drip running down from some splats, longer the older it is.
      if (a3 > 0.55) {
        const drip = Math.min(150, age * 0.09) * (0.5 + a1);
        ctx.globalAlpha = 0.7 * grow;
        ctx.strokeStyle = BLOOD_DARK;
        ctx.lineWidth = 7 + a2 * 6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(sx, sy + r * 0.4);
        ctx.lineTo(sx + (a2 - 0.5) * 8, sy + r * 0.4 + drip);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(sx + (a2 - 0.5) * 8, sy + r * 0.4 + drip, ctx.lineWidth * 0.75, 0, Math.PI * 2);
        ctx.fillStyle = BLOOD_DARK;
        ctx.fill();
      }
    } else if (age < 750) {
      // Fresh droplets thrown by this tick.
      const drops = value > 32 ? 3 : 6;
      for (let d = 0; d < drops; d++) {
        const seed = i * 977 + d * 61;
        const ang = rand(seed) * Math.PI * 2;
        const speed = 0.14 + rand(seed + 3) * 0.34;
        const x = slot.cx + Math.cos(ang) * speed * age;
        const y = slot.cy + Math.sin(ang) * speed * age * 0.7 + 0.00045 * age * age;
        ctx.globalAlpha = 0.85 * (1 - age / 750);
        ctx.fillStyle = d % 2 === 0 ? BLOOD : RED;
        ctx.beginPath();
        ctx.arc(x, y, 4 + rand(seed + 5) * 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Destruction around the deaths counter: a scorch blotch, cracks that
 * keep spreading with every death, dust puffs, falling shards and a
 * rubble pile that grows under the number.
 */
function drawDestruction(
  ctx: CanvasRenderingContext2D,
  t: number,
  slot: KdaSlot,
  value: number,
  state: CounterState,
  foreground: boolean,
) {
  if (state.shown <= 0) return;
  const intensity = Math.min(1, state.shown / 14);
  ctx.save();
  if (!foreground) {
    // Scorch / crater darkening behind the digits.
    const r = slot.size * (0.75 + intensity * 0.85);
    const grad = ctx.createRadialGradient(slot.cx, slot.cy, 10, slot.cx, slot.cy, r);
    grad.addColorStop(0, `rgba(0,0,0,${0.42 + intensity * 0.3})`);
    grad.addColorStop(0.7, `rgba(10,8,6,${0.25 + intensity * 0.25})`);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(slot.cx, slot.cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const cracks = Math.min(state.shown, 24);
  for (let i = 1; i <= cracks; i++) {
    const age = t - tickTime(DEATHS_PHASE, value, i);
    if (age < 0) continue;
    if (!foreground) {
      // Dust puff kicked up by this death.
      if (age < 900) {
        const p = age / 900;
        ctx.globalAlpha = 0.13 * (1 - p);
        ctx.fillStyle = "#9aa3ad";
        for (let d = 0; d < 4; d++) {
          const seed = i * 733 + d * 47;
          const x = slot.cx + (rand(seed) - 0.5) * slot.width * 1.5 + (rand(seed + 2) - 0.5) * 90 * p;
          const y = slot.cy + (rand(seed + 4) - 0.5) * slot.size - 46 * p;
          ctx.beginPath();
          ctx.arc(x, y, 12 + p * 34 * (0.6 + rand(seed + 6)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      continue;
    }
    // Jagged crack radiating out, lengthening right after the tick.
    const grow = clamp01(age / 320);
    const baseAng = rand(i * 41 + 3) * Math.PI * 2;
    const len = (65 + rand(i * 53 + 9) * 125) * (0.55 + intensity * 0.65) * grow;
    const steps = 6;
    const x = slot.cx + (rand(i * 67) - 0.5) * slot.width * 0.7;
    const y = slot.cy + (rand(i * 71) - 0.5) * slot.size * 0.6;
    ctx.globalAlpha = 0.85;
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass === 0 ? "rgba(220,228,238,0.35)" : "rgba(0,0,0,0.9)";
      ctx.lineWidth = pass === 0 ? 8 : 4.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x + (pass === 0 ? 2 : 0), y + (pass === 0 ? 2 : 0));
      let px = x;
      let py = y;
      for (let s = 1; s <= steps; s++) {
        const ang = baseAng + (rand(i * 181 + s * 23) - 0.5) * 0.85;
        px += Math.cos(ang) * (len / steps);
        py += Math.sin(ang) * (len / steps) * 0.82;
        ctx.lineTo(px + (pass === 0 ? 2 : 0), py + (pass === 0 ? 2 : 0));
      }
      ctx.stroke();
    }
    // A short branch crack once the main one has spread.
    if (i % 2 === 0 && grow >= 1) {
      const bx = x + Math.cos(baseAng) * len * 0.55;
      const by = y + Math.sin(baseAng) * len * 0.45;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(
        bx + Math.cos(baseAng + 0.9) * len * 0.34,
        by + Math.sin(baseAng + 0.9) * len * 0.28,
      );
      ctx.stroke();
    }
    // Shards falling from the counter on this tick.
    if (age < 850) {
      for (let d = 0; d < 5; d++) {
        const seed = i * 613 + d * 37;
        const sx = slot.cx + (rand(seed) - 0.5) * slot.width * 1.3;
        const sy = slot.cy - slot.size * 0.3 + 0.00028 * age * age + rand(seed + 2) * 30;
        const sz = 6 + rand(seed + 4) * 13;
        const rot = rand(seed + 6) * Math.PI + age * 0.006 * (rand(seed + 8) - 0.3);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.9 * (1 - age / 850);
        ctx.fillStyle = d % 2 === 0 ? "#c7d0da" : "#6b7684";
        ctx.beginPath();
        ctx.moveTo(-sz, sz * 0.6);
        ctx.lineTo(sz, sz * 0.4);
        ctx.lineTo(0, -sz);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }
  if (foreground) {
    // Rubble pile under the number, one chunk per death.
    const chunks = Math.min(state.shown * 3, 44);
    for (let i = 0; i < chunks; i++) {
      const seed = i * 271 + 19;
      const x = slot.cx + (rand(seed) - 0.5) * (slot.width + 170);
      const y = slot.baseline + 68 + rand(seed + 2) * 10 - Math.abs(rand(seed) - 0.5) * 20;
      const sz = 10 + rand(seed + 4) * 17;
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = i % 3 === 0 ? "#8b95a3" : i % 3 === 1 ? "#59636f" : "#39424e";
      ctx.beginPath();
      ctx.moveTo(x - sz, y);
      ctx.lineTo(x + sz, y);
      ctx.lineTo(x + (rand(seed + 6) - 0.5) * sz, y - sz * 0.9);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Assists as spirit souls: each tick releases a glowing soul that
 * spirals up and out around the assists number and settles into the
 * ring of souls orbiting it — denser and brighter the more assists.
 * (The souls Deadlock pays out for helping on a kill.)
 */
function drawSouls(
  ctx: CanvasRenderingContext2D,
  t: number,
  slot: KdaSlot,
  value: number,
  state: CounterState,
  foreground: boolean,
) {
  if (state.shown <= 0) return;
  const intensity = Math.min(1, state.shown / 16);
  const orbitRx = slot.width * 0.72 + 34;
  const orbitRy = slot.size * 0.52;
  ctx.save();
  if (!foreground) {
    // Aura behind the assists digits.
    const r = slot.size * (0.8 + intensity * 0.7);
    const grad = ctx.createRadialGradient(slot.cx, slot.cy, 8, slot.cx, slot.cy, r);
    grad.addColorStop(0, `rgba(69,224,184,${0.22 + intensity * 0.22})`);
    grad.addColorStop(1, "rgba(69,224,184,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(slot.cx, slot.cy, r, 0, Math.PI * 2);
    ctx.fill();
    // Pulse ring on the latest tick, expanding toward the orbit.
    if (state.lastTickAge !== null && state.lastTickAge < 700) {
      const p = state.lastTickAge / 700;
      ctx.globalAlpha = 0.5 * (1 - p);
      ctx.strokeStyle = SOUL;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(
        slot.cx,
        slot.cy,
        orbitRx * (0.35 + 0.65 * p),
        orbitRy * (0.35 + 0.65 * p),
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    return;
  }
  // One soul per tick: it emerges from the number, spirals up and out
  // around it, and fades as it joins the orbiting ring.
  for (let i = 1; i <= state.shown; i++) {
    const age = t - tickTime(ASSISTS_PHASE, value, i);
    if (age < 0 || age > 1200) continue;
    const u = clamp01(age / 1200);
    // Golden-angle start so successive souls spread around the ring.
    const startAng = i * 2.39996;
    const pointAt = (uu: number) => {
      const ang = startAng + uu * Math.PI * 1.35;
      const grow = 0.18 + 0.82 * (1 - Math.pow(1 - uu, 2));
      return {
        x: slot.cx + Math.cos(ang) * orbitRx * grow,
        y:
          slot.cy +
          Math.sin(ang) * orbitRy * grow -
          uu * slot.size * 0.12 +
          Math.sin(t * 0.01 + i * 1.7) * 5,
      };
    };
    const fade = Math.min(1, u / 0.15) * (1 - clamp01((u - 0.72) / 0.28));
    for (let trail = 4; trail >= 0; trail--) {
      const tu = Math.max(0, u - trail * 0.045);
      const pt = pointAt(tu);
      const r = (trail === 0 ? 15 : 11 - trail * 2) * (0.7 + intensity * 0.5);
      ctx.globalAlpha = (trail === 0 ? 0.95 : 0.38 - trail * 0.07) * fade;
      ctx.shadowColor = SOUL;
      ctx.shadowBlur = trail === 0 ? 26 : 12;
      ctx.fillStyle = trail === 0 ? SOUL_CORE : SOUL;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(2, r), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.shadowBlur = 0;
  // Souls orbiting the assists number, one per assist (capped), so the
  // finished card keeps the glow. They bob slowly with time.
  const orbiters = Math.min(state.shown, 14);
  for (let i = 0; i < orbiters; i++) {
    const ang = (i / Math.max(1, orbiters)) * Math.PI * 2 + t * 0.00045;
    const x = slot.cx + Math.cos(ang) * orbitRx;
    const y = slot.cy + Math.sin(ang) * orbitRy + Math.sin(t * 0.004 + i * 2.1) * 7;
    const r = 7 + rand(i * 97 + 5) * 7;
    ctx.globalAlpha = 0.55 + 0.4 * Math.sin(t * 0.005 + i * 1.3) ** 2;
    ctx.shadowColor = SOUL;
    ctx.shadowBlur = 18;
    ctx.fillStyle = SOUL;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = SOUL_CORE;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws the card at time `tMs` (0..MATCH_CARD_DURATION_MS) onto the
 * canvas, whose width/height the caller sets from MATCH_CARD_SIZES.
 */
export function drawMatchCardFrame(
  canvas: HTMLCanvasElement,
  prepared: PreparedMatchCard,
  tMs: number,
): void {
  const { data, art, avatar } = prepared;
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const t = Math.min(tMs, MATCH_CARD_DURATION_MS);
  const pad = 72;
  const contentW = w - pad * 2;

  // Background: hero art with a slow zoom-out, scrims for legibility.
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  if (art) {
    const zoom = 1.1 - 0.08 * segment(t, 0, MATCH_CARD_DURATION_MS);
    const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight) * zoom;
    const dw = art.naturalWidth * scale;
    const dh = art.naturalHeight * scale;
    // Focus the crop on the upper part of the portrait (the face).
    ctx.drawImage(art, (w - dw) / 2, (h - dh) * 0.18, dw, dh);
  }
  ctx.fillStyle = "rgba(6,10,18,0.28)";
  ctx.fillRect(0, 0, w, h);
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(4,8,16,0.55)");
  shade.addColorStop(0.3, "rgba(4,8,16,0.05)");
  shade.addColorStop(0.58, "rgba(4,8,16,0.55)");
  shade.addColorStop(1, BG);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const vignette = ctx.createRadialGradient(w / 2, h * 0.4, w * 0.25, w / 2, h * 0.5, w * 0.95);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(2,6,12,0.45)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);

  // Diagonal accent slashes + top bar (same identity as the share card).
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = ACCENT;
  for (let i = 0; i < 3; i++) {
    const sx = w - 210 + i * 56;
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx + 26, 0);
    ctx.lineTo(sx - 54, 150);
    ctx.lineTo(sx - 80, 150);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, 0, w, 10);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Kicker
  const kickerP = segment(t, 200, 700);
  if (kickerP > 0) {
    ctx.save();
    ctx.globalAlpha = kickerP;
    ctx.fillStyle = ACCENT;
    ctx.font = "700 34px 'IBM Plex Mono', monospace";
    const kicker = data.kicker.toUpperCase();
    const y = pad + 34 + (1 - kickerP) * 18;
    ctx.fillText(kicker, pad, y);
    const kickerW = ctx.measureText(kicker).width;
    ctx.fillStyle = data.won === false ? RED : ACCENT2;
    ctx.beginPath();
    ctx.arc(pad + kickerW + 30, y - 12, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Bottom-up layout cursor: footer, chips, K/D/A, meta, pill, hero name.
  const chips = data.chips.slice(0, 6);
  const chipRows = Math.max(1, Math.ceil(chips.length / 3));
  const chipH = 148;
  const chipGap = 20;
  const chipsH = chipRows * chipH + (chipRows - 1) * chipGap;
  const chipsTop = h - 150 - chipsH;
  const kdaBaseline = chipsTop - 82;
  const kdaLabelBaseline = kdaBaseline - 198;
  const metaBaseline = kdaLabelBaseline - 58;
  const pillBottom = metaBaseline - 34;
  const heroBaseline = pillBottom - 84;

  // Hero name
  const heroP = segment(t, 550, 900);
  if (heroP > 0) {
    ctx.save();
    ctx.globalAlpha = heroP;
    ctx.fillStyle = TEXT;
    fitFont(ctx, data.heroName, contentW, 124, (s) => `900 ${s}px 'Archivo', sans-serif`);
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 6;
    ctx.fillText(data.heroName, pad, heroBaseline + (1 - heroP) * 36);
    ctx.restore();
  }

  // Result pill + meta line
  const pillP = segmentBack(t, 1200, 550);
  if (data.won !== null && pillP > 0) {
    const label = data.won ? "VITÓRIA" : "DERROTA";
    ctx.save();
    ctx.font = "700 32px 'IBM Plex Mono', monospace";
    const pillW = ctx.measureText(label).width + 56;
    const pillH = 58;
    const cx = pad + pillW / 2;
    const cy = pillBottom - pillH / 2;
    ctx.translate(cx, cy);
    ctx.scale(Math.max(0.01, pillP), Math.max(0.01, pillP));
    ctx.globalAlpha = clamp01(pillP);
    ctx.fillStyle = data.won ? ACCENT2 : RED;
    roundRect(ctx, -pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = data.won ? "#14240a" : "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText(label, 0, 12);
    ctx.restore();
  }
  const metaP = segment(t, 1400, 700);
  if (metaP > 0 && data.metaLine) {
    ctx.save();
    ctx.globalAlpha = metaP;
    ctx.fillStyle = DIM;
    fitFont(ctx, data.metaLine, contentW, 32, (s) => `600 ${s}px 'IBM Plex Mono', monospace`);
    ctx.fillText(data.metaLine, pad, metaBaseline + (1 - metaP) * 16);
    ctx.restore();
  }

  // K/D/A counters, one at a time, each with its own effect: blood for
  // kills, destruction for deaths, spirit souls for assists. Slots are
  // sized from the final numbers so digits never shift the layout.
  const kdaValues = [data.kills, data.deaths, data.assists];
  const kdaStates = kdaValues.map((value, i) =>
    counterState(t, KDA_PHASES[i] ?? KILLS_PHASE, value),
  );
  const kdaP = segment(t, 1800, 600);
  if (kdaP > 0) {
    const finalText = kdaValues.join("/");
    const size = fitFont(
      ctx,
      finalText,
      contentW,
      176,
      (s) => `700 ${s}px 'IBM Plex Mono', monospace`,
    );
    ctx.font = `700 ${size}px 'IBM Plex Mono', monospace`;
    const slashW = ctx.measureText("/").width;
    const slots: KdaSlot[] = [];
    let slotX = pad;
    kdaValues.forEach((value, i) => {
      const width = ctx.measureText(String(value)).width;
      slots.push({
        cx: slotX + width / 2,
        cy: kdaBaseline - size * 0.36,
        baseline: kdaBaseline,
        width,
        size,
      });
      slotX += width + (i < 2 ? slashW : 0);
    });
    const killsSlot = slots[0] ?? { cx: pad, cy: kdaBaseline, baseline: kdaBaseline, width: 0, size };
    const deathsSlot = slots[1] ?? killsSlot;
    const assistsSlot = slots[2] ?? killsSlot;
    const killsState = kdaStates[0] ?? counterState(t, KILLS_PHASE, data.kills);
    const deathsState = kdaStates[1] ?? counterState(t, DEATHS_PHASE, data.deaths);
    const assistsState = kdaStates[2] ?? counterState(t, ASSISTS_PHASE, data.assists);

    // Effects behind the digits.
    ctx.save();
    ctx.globalAlpha = kdaP;
    drawBlood(ctx, t, killsSlot, data.kills, killsState, false);
    drawDestruction(ctx, t, deathsSlot, data.deaths, deathsState, false);
    drawSouls(ctx, t, assistsSlot, data.assists, assistsState, false);
    ctx.restore();

    // The digits themselves. The counter in its phase is spotlit; the
    // others wait dimmed. Each tick pulses (kills/assists) or shakes
    // (deaths), harder as the number grows.
    const baseColors = [AMBER, DIM, TEXT];
    const hotColors = [RED, "#e8edf3", SOUL];
    ctx.save();
    ctx.globalAlpha = kdaP;
    ctx.font = `700 ${size}px 'IBM Plex Mono', monospace`;
    ctx.textAlign = "center";
    slots.forEach((slot, i) => {
      const state = kdaStates[i] ?? killsState;
      const value = kdaValues[i] ?? 0;
      const lit = state.active || state.done;
      const heat = value > 0 ? Math.min(1, state.shown / Math.max(6, value)) : 0;
      ctx.save();
      ctx.globalAlpha = kdaP * (lit ? 1 : 0.38);
      let dx = 0;
      let dy = 0;
      let scale = 1;
      if (state.lastTickAge !== null && state.active) {
        const decay = Math.exp(-state.lastTickAge / 130);
        if (i === 1) {
          const amp = (2 + Math.min(9, value)) * decay;
          dx = Math.sin(t * 0.11) * amp;
          dy = Math.cos(t * 0.13) * amp * 0.6;
        } else {
          scale = 1 + (i === 0 ? 0.13 : 0.09) * decay;
        }
      }
      ctx.translate(slot.cx + dx, slot.baseline + dy);
      ctx.scale(scale, scale);
      if (i === 2 && state.shown > 0) {
        ctx.shadowColor = SOUL;
        ctx.shadowBlur = 10 + Math.min(26, state.shown * 1.6);
      } else if (i === 0 && state.shown > 0) {
        ctx.shadowColor = "rgba(193,18,31,0.8)";
        ctx.shadowBlur = Math.min(22, state.shown);
      } else {
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 5;
      }
      ctx.fillStyle = heat > 0.55 ? (hotColors[i] ?? TEXT) : (baseColors[i] ?? TEXT);
      ctx.fillText(String(state.shown), 0, 0);
      ctx.restore();
      if (i < 2) {
        ctx.save();
        ctx.globalAlpha = kdaP * 0.55;
        ctx.fillStyle = DIM;
        ctx.fillText("/", slot.cx + slot.width / 2 + slashW / 2, kdaBaseline);
        ctx.restore();
      }
    });
    ctx.restore();

    // Effects in front of the digits: droplets, cracks, debris, souls.
    ctx.save();
    ctx.globalAlpha = kdaP;
    drawBlood(ctx, t, killsSlot, data.kills, killsState, true);
    drawDestruction(ctx, t, deathsSlot, data.deaths, deathsState, true);
    drawSouls(ctx, t, assistsSlot, data.assists, assistsState, true);
    ctx.restore();

    // Per-counter labels under the digits; the active one lights up.
    const labels = ["ABATES", "MORTES", "ASSISTÊNCIAS"];
    const labelColors = [RED, "#c7d0da", SOUL];
    ctx.save();
    ctx.textAlign = "center";
    slots.forEach((slot, i) => {
      const state = kdaStates[i] ?? killsState;
      const label = labels[i] ?? "";
      const labelSize = fitFont(
        ctx,
        label,
        Math.max(slot.width + slashW, 150),
        27,
        (s) => `700 ${s}px 'IBM Plex Mono', monospace`,
      );
      ctx.font = `700 ${labelSize}px 'IBM Plex Mono', monospace`;
      ctx.globalAlpha = kdaP * (state.active ? 1 : state.done ? 0.85 : 0.45);
      ctx.fillStyle = labelColors[i] ?? TEXT;
      ctx.fillText(label, slot.cx, kdaBaseline + 44);
      if (state.active) {
        const w2 = ctx.measureText(label).width;
        ctx.globalAlpha = kdaP;
        roundRect(ctx, slot.cx - w2 / 2, kdaBaseline + 54, w2, 5, 2.5);
        ctx.fill();
      }
    });
    ctx.restore();
    ctx.textAlign = "left";
  }

  // Stat chips, staggering in with counting values.
  const chipW = (contentW - chipGap * 2) / 3;
  chips.forEach((chip, i) => {
    const p = segment(t, 6850 + i * 240, 700);
    if (p <= 0) return;
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = pad + col * (chipW + chipGap);
    const y = chipsTop + row * (chipH + chipGap) + (1 - p) * 26;
    ctx.save();
    ctx.globalAlpha = p;
    ctx.fillStyle = CHIP_BG;
    roundRect(ctx, x, y, chipW, chipH, 22);
    ctx.fill();
    ctx.strokeStyle = "rgba(102,192,244,0.25)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = i === 0 ? AMBER : ACCENT;
    roundRect(ctx, x + 24, y + 22, 44, 8, 4);
    ctx.fill();
    ctx.fillStyle = TEXT;
    const value = formatChipValue(chip, segment(t, 6850 + i * 240, 950));
    fitFont(ctx, value, chipW - 40, 58, (s) => `700 ${s}px 'IBM Plex Mono', monospace`);
    ctx.fillText(value, x + 24, y + 96);
    ctx.fillStyle = DIM;
    const label = chip.label.toUpperCase();
    fitFont(ctx, label, chipW - 40, 25, (s) => `700 ${s}px 'Archivo', sans-serif`);
    ctx.fillText(label, x + 24, y + 130);
    ctx.restore();
  });

  // Player + footer row
  const footP = segment(t, 8150, 700);
  if (footP > 0) {
    ctx.save();
    ctx.globalAlpha = footP;
    const rowY = h - 58;
    let x = pad;
    if (avatar) {
      const r = 28;
      ctx.save();
      ctx.beginPath();
      ctx.arc(x + r, rowY - 14, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatar, x, rowY - 14 - r, r * 2, r * 2);
      ctx.restore();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + r, rowY - 14, r, 0, Math.PI * 2);
      ctx.stroke();
      x += r * 2 + 18;
    }
    ctx.fillStyle = TEXT;
    ctx.font = "800 38px 'Archivo', sans-serif";
    ctx.fillText(data.personaName, x, rowY);
    ctx.fillStyle = ACCENT;
    ctx.font = "700 26px 'IBM Plex Mono', monospace";
    ctx.textAlign = "right";
    ctx.fillText(data.footer.toUpperCase(), w - pad, rowY);
    ctx.restore();
  }
}

/** PNG blob of the finished card (final animation frame). */
export async function renderMatchCardPng(
  data: MatchCardData,
  format: MatchCardFormat,
): Promise<Blob> {
  const prepared = await prepareMatchCard(data);
  const { w, h } = MATCH_CARD_SIZES[format];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  drawMatchCardFrame(canvas, prepared, MATCH_CARD_DURATION_MS);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Não consegui gerar a imagem do card.");
  return blob;
}

// ---------------------------------------------------------------------------
// Voice lines (patron first, then the hero), background theme, recording
// ---------------------------------------------------------------------------

const audioBytesCache = new Map<string, Promise<ArrayBuffer | null>>();

function loadAudioBytes(url: string | null): Promise<ArrayBuffer | null> {
  if (!url) return Promise.resolve(null);
  const cached = audioBytesCache.get(url);
  if (cached) return cached;
  const promise = fetch(url)
    .then(async (res) => (res.ok ? await res.arrayBuffer() : null))
    .catch(() => null);
  audioBytesCache.set(url, promise);
  return promise;
}

/** Card time when there is no sound: animation plus a closing hold. */
const SILENT_TOTAL_MS = MATCH_CARD_DURATION_MS + 1500;

interface DecodedMatchCardSounds {
  heroBuffer: AudioBuffer | null;
  patronBuffer: AudioBuffer | null;
  themeBuffer: AudioBuffer | null;
  /** When each voice line starts on the card timeline (null = absent). */
  patronAtMs: number | null;
  heroAtMs: number | null;
  /** Total card time including both lines and a closing hold. */
  totalMs: number;
}

/**
 * Voice order: the patron opens the card as the hero name lands,
 * and the hero replies after a short gap. When one line is
 * missing, the other opens the card instead. The finished frame
 * is held until the last word plus a beat.
 */
function voiceTimings(heroDurationMs: number | null, patronDurationMs: number | null) {
  let patronAtMs: number | null = null;
  let heroAtMs: number | null = null;
  let endMs = MATCH_CARD_DURATION_MS;
  if (patronDurationMs !== null) {
    patronAtMs = FIRST_LINE_AT_MS;
    endMs = Math.max(endMs, patronAtMs + patronDurationMs);
  }
  if (heroDurationMs !== null) {
    heroAtMs =
      patronAtMs !== null && patronDurationMs !== null
        ? patronAtMs + patronDurationMs + LINE_GAP_MS
        : FIRST_LINE_AT_MS;
    endMs = Math.max(endMs, heroAtMs + heroDurationMs);
  }
  return { patronAtMs, heroAtMs, totalMs: Math.max(SILENT_TOTAL_MS, endMs + 600) };
}

/**
 * Fetches and decodes the card's sounds on `ctx` (decoding works
 * while the context is still suspended, so this can run before any
 * user gesture). Null when nothing could be loaded — the card
 * then plays silent instead of failing.
 */
async function decodeMatchCardSounds(
  ctx: BaseAudioContext,
  sounds: MatchCardSounds | null | undefined,
): Promise<DecodedMatchCardSounds | null> {
  if (!sounds || (!sounds.heroLineUrl && !sounds.patronLineUrl && !sounds.themeUrl)) {
    return null;
  }
  try {
    const [heroBytes, patronBytes, themeBytes] = await Promise.all([
      loadAudioBytes(sounds.heroLineUrl),
      loadAudioBytes(sounds.patronLineUrl),
      loadAudioBytes(sounds.themeUrl),
    ]);
    const decode = async (bytes: ArrayBuffer | null) =>
      bytes ? await ctx.decodeAudioData(bytes.slice(0)) : null;
    const [heroBuffer, patronBuffer, themeBuffer] = await Promise.all([
      decode(heroBytes),
      decode(patronBytes),
      decode(themeBytes),
    ]);
    if (!heroBuffer && !patronBuffer && !themeBuffer) return null;
    const timings = voiceTimings(
      heroBuffer ? heroBuffer.duration * 1000 : null,
      patronBuffer ? patronBuffer.duration * 1000 : null,
    );
    return { heroBuffer, patronBuffer, themeBuffer, ...timings };
  } catch {
    return null;
  }
}

/**
 * Theme levels: the title theme and the voice lines sit at about the
 * same loudness in the game files, so the bed runs well under the
 * speech (ducked) and comes up between the lines.
 */
const THEME_BASE_GAIN = 0.42;
const THEME_DUCKED_GAIN = 0.16;

/**
 * Schedules already-decoded sounds on `ctx` relative to
 * `startAtCtxTime` (the animation's t=0 on the audio clock): the
 * title theme as a background bed for the whole card (fading in,
 * ducking under each voice line, fading out at the end), the
 * patron line first and the hero line right after it.
 * `destination` is ctx.destination for the preview, or a
 * MediaStreamDestination when recording.
 */
function scheduleDecodedSounds(
  ctx: BaseAudioContext,
  destination: AudioNode,
  decoded: DecodedMatchCardSounds,
  startAtCtxTime: number,
): { stop: () => void } {
  const { heroBuffer, patronBuffer, themeBuffer, patronAtMs, heroAtMs, totalMs } = decoded;
  const sources: AudioBufferSourceNode[] = [];
  const play = (buffer: AudioBuffer, atMs: number, gainValue: number) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = gainValue;
    source.connect(gain).connect(destination);
    source.start(startAtCtxTime + atMs / 1000);
    sources.push(source);
  };

  const speech: { startMs: number; endMs: number }[] = [];
  if (patronBuffer && patronAtMs !== null) {
    play(patronBuffer, patronAtMs, 1);
    speech.push({ startMs: patronAtMs, endMs: patronAtMs + patronBuffer.duration * 1000 });
  }
  if (heroBuffer && heroAtMs !== null) {
    play(heroBuffer, heroAtMs, 0.95);
    speech.push({ startMs: heroAtMs, endMs: heroAtMs + heroBuffer.duration * 1000 });
  }

  if (themeBuffer) {
    const source = ctx.createBufferSource();
    source.buffer = themeBuffer;
    source.loop = true;
    const gain = ctx.createGain();
    const at = (ms: number) => startAtCtxTime + ms / 1000;
    // Gain keypoints: fade in (already ducked when the patron is
    // about to speak), dip under each voice line, come back up
    // between them, and fade out over the closing hold.
    const firstSpeech = speech[0];
    const keypoints: { ms: number; gain: number }[] = [
      { ms: 0, gain: 0 },
      {
        ms: 800,
        gain: firstSpeech && firstSpeech.startMs < 800 ? THEME_DUCKED_GAIN : THEME_BASE_GAIN,
      },
    ];
    for (const line of speech) {
      if (line.startMs - 300 > 800) {
        keypoints.push({ ms: line.startMs - 300, gain: THEME_BASE_GAIN });
      }
      keypoints.push({ ms: line.startMs + 100, gain: THEME_DUCKED_GAIN });
      keypoints.push({ ms: line.endMs, gain: THEME_DUCKED_GAIN });
      // Come back up only when there is room before the fade-out;
      // the last line ends ~600ms before the card does.
      if (line.endMs + 600 < totalMs - 900) {
        keypoints.push({ ms: line.endMs + 600, gain: THEME_BASE_GAIN });
      }
    }
    const fadeStartMs = totalMs - 1200;
    const speakingAtFade = speech.some(
      (line) => line.startMs <= fadeStartMs && fadeStartMs <= line.endMs,
    );
    keypoints.push({
      ms: fadeStartMs,
      gain: speakingAtFade ? THEME_DUCKED_GAIN : THEME_BASE_GAIN,
    });
    keypoints.push({ ms: totalMs, gain: 0 });
    keypoints.sort((a, b) => a.ms - b.ms);
    gain.gain.setValueAtTime(0, at(0));
    let lastMs = 0;
    for (const point of keypoints) {
      if (point.ms <= lastMs) continue;
      gain.gain.linearRampToValueAtTime(point.gain, at(point.ms));
      lastMs = point.ms;
    }
    source.connect(gain).connect(destination);
    source.start(at(0));
    source.stop(at(totalMs) + 0.1);
    sources.push(source);
  }
  return {
    stop: () => {
      for (const source of sources) {
        try {
          source.stop();
        } catch {
          // already ended
        }
      }
    },
  };
}

/**
 * The card's sounds, fetched and decoded ahead of time so the
 * animation and the audio start (and restart) as one thing — no
 * loading gap between pressing play and hearing the patron.
 */
export interface PreparedMatchCardSounds {
  /** Total card time including both lines and the closing hold. */
  totalMs: number;
  withSound: boolean;
  /**
   * Starts the sounds from the top (stopping any current run) and
   * reports how many ms from now the card's t=0 lands, so the
   * caller can anchor the animation clock to the same beat. With
   * `autoplayTimeoutMs`, gives up (null, nothing scheduled) when
   * the browser will not let audio start without a gesture yet;
   * without it, waits for the context to run (call from a gesture).
   */
  start: (autoplayTimeoutMs?: number) => Promise<{ delayMs: number } | null>;
  stop: () => void;
  dispose: () => void;
}

/** Lead time between scheduling the sounds and the card's t=0. */
const START_DELAY_MS = 80;

export async function prepareMatchCardSounds(
  sounds: MatchCardSounds | null,
): Promise<PreparedMatchCardSounds> {
  const silent: PreparedMatchCardSounds = {
    totalMs: MATCH_CARD_LOOP_MS,
    withSound: false,
    start: async () => ({ delayMs: 0 }),
    stop: () => {},
    dispose: () => {},
  };
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || !sounds) return silent;
  const ctx = new AudioCtx();
  const decoded = await decodeMatchCardSounds(ctx, sounds);
  if (!decoded) {
    void ctx.close().catch(() => {});
    return silent;
  }
  let stopCurrent: (() => void) | null = null;
  const stop = () => {
    stopCurrent?.();
    stopCurrent = null;
  };
  return {
    totalMs: decoded.totalMs,
    withSound: true,
    stop,
    dispose: () => {
      stop();
      void ctx.close().catch(() => {});
    },
    start: async (autoplayTimeoutMs) => {
      stop();
      if (ctx.state !== "running") {
        try {
          const resumed = ctx.resume();
          if (autoplayTimeoutMs !== undefined) {
            await Promise.race([
              resumed,
              new Promise<void>((resolve) => setTimeout(resolve, autoplayTimeoutMs)),
            ]);
          } else {
            await resumed;
          }
        } catch {
          return null;
        }
      }
      if (ctx.state !== "running") return null;
      const scheduled = scheduleDecodedSounds(
        ctx,
        ctx.destination,
        decoded,
        ctx.currentTime + START_DELAY_MS / 1000,
      );
      stopCurrent = scheduled.stop;
      return { delayMs: START_DELAY_MS };
    },
  };
}

// --- Recorded-video engines ------------------------------------------------
// Why two engines: Chrome's MediaRecorder (126+) writes fragmented MP4
// with `mvhd duration = 0` and no fix-up, so any player that does not
// scan every fragment reads only the first one (~3.4s) — and the WebM
// path it used to take needs a hand-rolled Duration + Cues rebuild to
// survive Android galleries. The primary engine below encodes the
// card frame by frame with WebCodecs (VideoEncoder H.264 + AudioEncoder
// AAC) and muxes a real MP4 with mp4-muxer: `moov` up front (faststart),
// a correct `mvhd` duration, and a keyframe every second, so any
// parser reads the right length from the header alone. MediaRecorder
// stays as the fallback for browsers without WebCodecs (and for Safari
// 16.4–25 with sound, where VideoEncoder exists but AudioEncoder only
// arrived in Safari 26).
//
// Support matrix (checked at runtime with isConfigSupported, never by
// version sniffing — the only version-dependent branch is the bare
// "video/mp4" mime, see below):
//   VideoEncoder/VideoFrame: Chrome/Edge 94+, Firefox desktop 130+,
//     Safari 16.4+
//   AudioEncoder/AudioData:  Chrome/Edge 94+, Firefox desktop 130+,
//     Safari 26+ (Safari 16.4–25 is video-only)
//   MediaRecorder fallback:  everywhere else, incl. Firefox Android.
//
// Frame rate of the recorded video. The animation itself is a pure
// function of t (drawMatchCardFrame clamps t to the animation end),
// so frames carry explicit timestamps and the loop can catch up
// after a throttled tick instead of losing frames — see
// recordMatchCardVideoWebCodecs.
const VIDEO_FPS = 30;
const VIDEO_FRAME_MS = 1000 / VIDEO_FPS;
/** Keyframe every second, so seeking lands on a clean frame. */
const VIDEO_KEYFRAME_EVERY = VIDEO_FPS;
/** Bitrate of the H.264 track (same as the old MediaRecorder setting). */
const VIDEO_BITRATE = 10_000_000;
/** Sample rate of the rendered mix and the AAC track. */
const AUDIO_SAMPLE_RATE = 48000;
/** Bitrate of the AAC track (same as the old MediaRecorder setting). */
const AUDIO_BITRATE = 128_000;

export type MatchCardVideoEngine = "webcodecs" | "mediarecorder";

export interface MatchCardVideoResult {
  blob: Blob;
  ext: string;
  withSound: boolean;
  /** Which engine produced the file (for the UI note and diagnostics). */
  engine: MatchCardVideoEngine;
  /** True when the tab was hidden at any point during the recording. */
  hiddenDuringRecording: boolean;
}

/** VideoEncoder + VideoFrame present (Chrome 94+, Firefox 130+, Safari 16.4+). */
function webCodecsVideoSupported(): boolean {
  return (
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof VideoEncoder.isConfigSupported === "function"
  );
}

/** AudioEncoder + AudioData present (Chrome 94+, Firefox 130+, Safari 26+). */
function webCodecsAudioSupported(): boolean {
  return (
    typeof AudioEncoder !== "undefined" &&
    typeof AudioData !== "undefined" &&
    typeof AudioEncoder.isConfigSupported === "function"
  );
}

/** H.264 profiles the encoder accepts, best first (High L4.0 matches the old mime). */
const AVC_CODEC_CANDIDATES = ["avc1.640028", "avc1.64002a", "avc1.4d0028", "avc1.420028"];

async function pickAvcConfig(
  width: number,
  height: number,
): Promise<VideoEncoderConfig | null> {
  for (const codec of AVC_CODEC_CANDIDATES) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: VIDEO_BITRATE,
      framerate: VIDEO_FPS,
      // AVCC (length-prefixed NAL units) is what mp4-muxer expects;
      // without it the encoder may emit Annex B, which muxes badly.
      avc: { format: "avc" },
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return config;
    } catch {
      // keep probing
    }
  }
  return null;
}

async function pickAacConfig(): Promise<AudioEncoderConfig | null> {
  const config: AudioEncoderConfig = {
    codec: "mp4a.40.2",
    sampleRate: AUDIO_SAMPLE_RATE,
    numberOfChannels: 2,
    bitrate: AUDIO_BITRATE,
  };
  try {
    const support = await AudioEncoder.isConfigSupported(config);
    if (support.supported) return config;
  } catch {
    // fall through to the configure probe
  }
  // isConfigSupported is a hint, not the verdict: Chromium's AAC
  // capability query can say "no" on Linux while configure() +
  // encode() still work — and, worse, configure() does NOT throw for
  // an unsupported codec: the failure arrives async through the
  // encoder's error callback ("NotSupportedError: Unsupported codec
  // type", measured on Chromium 158/Linux, where neither mp4a.40.2
  // nor mp4a.40.5 encodes). So the probe must encode one silent AAC
  // frame and wait for a real output chunk (or the error / flush),
  // not just configure(). A configure-only probe gives a false
  // positive here and the recording then fails halfway through.
  return (await probeAacEncode(config)) ? config : null;
}

/**
 * Encodes one silent AAC frame and reports whether a real output
 * chunk comes out. Resolves false on encoder error, flush failure,
 * or a 3s timeout (an encoder that buffers without emitting and
 * without failing resolves false once flush settles with no chunks).
 */
async function probeAacEncode(config: AudioEncoderConfig): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    let settled = false;
    let chunks = 0;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        encoder.close();
      } catch {
        // already closed / errored
      }
      resolve(ok);
    };
    const timer = window.setTimeout(() => done(false), 3000);
    const encoder = new AudioEncoder({
      output: () => {
        chunks++;
      },
      error: () => done(false),
    });
    try {
      encoder.configure(config);
      const data = new Float32Array(1024 * config.numberOfChannels);
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate: config.sampleRate,
        numberOfFrames: 1024,
        numberOfChannels: config.numberOfChannels,
        timestamp: 0,
        data,
      });
      try {
        encoder.encode(audioData);
      } finally {
        audioData.close();
      }
      void encoder
        .flush()
        .then(() => done(chunks > 0))
        .catch(() => done(false));
    } catch {
      done(false);
    }
  });
}

/**
 * Renders the card's whole mix (patron line, hero line, theme bed with
 * the same ducking envelope as the preview) into one buffer with an
 * OfflineAudioContext — no real-time playback, no autoplay gesture
 * needed, and the timeline starts exactly at t=0 like the video
 * frames do.
 */
async function renderCardAudioOffline(
  decoded: DecodedMatchCardSounds,
): Promise<AudioBuffer> {
  const length = Math.max(
    1,
    Math.ceil((decoded.totalMs / 1000) * AUDIO_SAMPLE_RATE),
  );
  const ctx = new OfflineAudioContext(2, length, AUDIO_SAMPLE_RATE);
  scheduleDecodedSounds(ctx, ctx.destination, decoded, 0);
  return ctx.startRendering();
}

/**
 * Feeds a rendered mix into an AudioEncoder in 1024-sample chunks
 * (one AAC frame each) with exact microsecond timestamps from t=0.
 */
async function encodeRenderedAudio(
  rendered: AudioBuffer,
  encoder: AudioEncoder,
): Promise<void> {
  const channels = rendered.numberOfChannels;
  const channelData: Float32Array[] = [];
  for (let c = 0; c < channels; c++) channelData.push(rendered.getChannelData(c));
  const FRAME_SAMPLES = 1024;
  for (let offset = 0; offset < rendered.length; offset += FRAME_SAMPLES) {
    const frames = Math.min(FRAME_SAMPLES, rendered.length - offset);
    // f32-planar layout: all of channel 0, then all of channel 1.
    const data = new Float32Array(frames * channels);
    for (let c = 0; c < channels; c++) {
      data.set(channelData[c]!.subarray(offset, offset + frames), c * frames);
    }
    const audioData = new AudioData({
      format: "f32-planar",
      sampleRate: rendered.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((offset / rendered.sampleRate) * 1e6),
      data,
    });
    try {
      encoder.encode(audioData);
    } finally {
      audioData.close();
    }
    // Don't let the queue grow unbounded while the video loop runs.
    // Microtask yield, not a timer: setTimeout(0) in a hidden tab is
    // throttled to 1 Hz and would stall the whole recording.
    if (encoder.encodeQueueSize >= 8) {
      await Promise.resolve();
    }
  }
  await encoder.flush();
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Primary engine: deterministic WebCodecs recording.
 *
 * The animation is a pure function of t, so every frame is drawn at
 * its own exact timestamp (i * 1000/30 ms) and encoded with that
 * timestamp — the file's timeline never depends on how fast the page
 * actually drew. When the tab is hidden, timers are throttled to ~1 Hz
 * and the loop wakes up late; instead of losing those frames (the old
 * MediaRecorder failure — 69 frames instead of 320), it draws and
 * encodes all the missed frames immediately on waking (catch-up).
 * The video still takes ~10.7s of wall time when visible and comes
 * out with exactly the right frame count and duration when hidden;
 * only the wall time grows. Keyframes go in every second.
 *
 * Audio (when requested) is rendered offline first and encoded to AAC
 * with exact timestamps, so voice lines and theme land on the same
 * t=0 as the picture — no drift, no MediaStream clock to fight.
 */
async function recordMatchCardVideoWebCodecs(
  data: MatchCardData,
  format: MatchCardFormat,
  onProgress: ((progress: number) => void) | undefined,
  sounds: MatchCardSounds | null | undefined,
): Promise<MatchCardVideoResult> {
  const wantsSound = Boolean(
    sounds && (sounds.heroLineUrl || sounds.patronLineUrl || sounds.themeUrl),
  );
  const avcConfig = await pickAvcConfig(
    MATCH_CARD_SIZES[format].w,
    MATCH_CARD_SIZES[format].h,
  );
  if (!avcConfig) throw new Error("no-avc");
  let aacConfig: AudioEncoderConfig | null = null;
  if (wantsSound) {
    if (!webCodecsAudioSupported()) throw new Error("no-audioencoder");
    aacConfig = await pickAacConfig();
    if (!aacConfig) throw new Error("no-aac");
  }

  const prepared = await prepareMatchCard(data);
  const { w, h } = MATCH_CARD_SIZES[format];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  drawMatchCardFrame(canvas, prepared, 0);

  // Decode + render the mix before the first frame: decoding works
  // while the context is suspended, so no gesture is needed here.
  // Any audio failure falls back to the silent card instead of
  // failing the download (same as the old MediaRecorder path).
  let renderedAudio: AudioBuffer | null = null;
  let totalMs = SILENT_TOTAL_MS;
  if (wantsSound) {
    try {
      const decodeCtx = new OfflineAudioContext(2, 1, AUDIO_SAMPLE_RATE);
      const decoded = await decodeMatchCardSounds(decodeCtx, sounds);
      if (decoded) {
        totalMs = decoded.totalMs;
        renderedAudio = await renderCardAudioOffline(decoded);
      }
    } catch {
      renderedAudio = null;
      totalMs = SILENT_TOTAL_MS;
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: w, height: h, frameRate: VIDEO_FPS },
    ...(renderedAudio
      ? {
          audio: {
            codec: "aac",
            numberOfChannels: renderedAudio.numberOfChannels,
            sampleRate: renderedAudio.sampleRate,
          },
        }
      : {}),
    // moov up front with the real duration (faststart); the whole
    // file is ~10s, so holding it in memory is cheap.
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let encodeError: Error | null = null;
  let videoChunks = 0;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
        videoChunks++;
      } catch (e) {
        encodeError = e instanceof Error ? e : new Error(String(e));
      }
    },
    error: (e) => {
      encodeError = e instanceof Error ? e : new Error(String(e));
    },
  });
  let audioEncoder: AudioEncoder | null = null;
  let audioChunks = 0;
  if (renderedAudio && aacConfig) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addAudioChunk(chunk, meta);
          audioChunks++;
        } catch (e) {
          encodeError = e instanceof Error ? e : new Error(String(e));
        }
      },
      error: (e) => {
        encodeError = e instanceof Error ? e : new Error(String(e));
      },
    });
  }

  let hiddenDuringRecording = false;
  const onVisibility = () => {
    if (document.hidden) hiddenDuringRecording = true;
  };
  document.addEventListener("visibilitychange", onVisibility);
  try {
    videoEncoder.configure(avcConfig);
    if (audioEncoder && aacConfig && renderedAudio) {
      audioEncoder.configure(aacConfig);
      await encodeRenderedAudio(renderedAudio, audioEncoder);
      if (encodeError) throw encodeError;
      // A configured encoder that yields no chunks (e.g. a codec the
      // query misreported) must not produce a silent "with sound"
      // file: fall back to MediaRecorder instead.
      if (audioChunks === 0) throw new Error("no-audio-chunks");
    }

    const totalFrames = Math.ceil(totalMs / VIDEO_FRAME_MS);
    const start = performance.now();
    let frameIndex = 0;
    while (frameIndex < totalFrames) {
      const targetMs = frameIndex * VIDEO_FRAME_MS;
      const nowMs = performance.now() - start;
      if (nowMs < targetMs) await sleep(targetMs - nowMs);
      // Catch-up: encode every frame whose time has come, including
      // all the ones missed while the tab was hidden.
      while (
        frameIndex < totalFrames &&
        performance.now() - start >= frameIndex * VIDEO_FRAME_MS
      ) {
        const tMs = frameIndex * VIDEO_FRAME_MS;
        drawMatchCardFrame(canvas, prepared, tMs);
        const timestampUs = Math.round(tMs * 1000);
        const frame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: Math.round(VIDEO_FRAME_MS * 1000),
        });
        try {
          videoEncoder.encode(frame, {
            keyFrame: frameIndex % VIDEO_KEYFRAME_EVERY === 0,
          });
        } finally {
          frame.close();
        }
        frameIndex++;
        onProgress?.(clamp01(tMs / totalMs));
        if (encodeError) throw encodeError;
        // Microtask yield, not a timer: setTimeout(0) in a hidden tab
        // is throttled to 1 Hz and would stall the catch-up loop
        // (measured: 174s wall for a 10.7s card before this fix).
        if (videoEncoder.encodeQueueSize >= 4) await Promise.resolve();
      }
    }
    await videoEncoder.flush();
    if (encodeError) throw encodeError;
    // Same guard on the video side: a mux with no video chunks is not
    // a video.
    if (videoChunks === 0) throw new Error("no-video-chunks");
    muxer.finalize();
    return {
      blob: new Blob([target.buffer], { type: "video/mp4" }),
      ext: "mp4",
      withSound: Boolean(renderedAudio),
      engine: "webcodecs",
      hiddenDuringRecording,
    };
  } finally {
    document.removeEventListener("visibilitychange", onVisibility);
    if (videoEncoder.state !== "closed") videoEncoder.close();
    if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
  }
}

// --- MediaRecorder fallback -------------------------------------------------
// Kept for browsers without WebCodecs video (or without AudioEncoder
// when sound is requested): Firefox for Android, Safari < 16.4, and
// Chrome < 94. Same canvas + sound mix as before, but with three
// fixes over the old code: the generic "video/mp4" mime is never
// accepted on Chromium (there it means VP9-in-MP4, which galleries
// mishandle — on Safari it is the native H.264 recorder, so it stays
// there); recorder errors reject instead of truncating silently; and
// an MP4 recording gets its duration fields patched in place
// (mvhd/tkhd/mdhd/mehd), the same approach the Muse app uses, while
// WebM keeps the Duration + Cues rebuild.

/**
 * Safari's bare "video/mp4" is its native H.264 recorder; Chromium's
 * is VP9-in-MP4. Only accept the bare mime where it means H.264.
 */
function isSafariWebKit(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /Safari/.test(ua) && !/Chrome|Chromium|Android/.test(ua);
}

const VIDEO_MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.640028",
  ...(isSafariWebKit() ? ["video/mp4"] : []),
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
];

const VIDEO_MIME_WITH_AUDIO_CANDIDATES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  ...(isSafariWebKit() ? ["video/mp4"] : []),
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

function pickVideoMime(withAudio: boolean): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  const candidates = withAudio ? VIDEO_MIME_WITH_AUDIO_CANDIDATES : VIDEO_MIME_CANDIDATES;
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // keep probing
    }
  }
  return null;
}

/** Whether this browser can record the animated card as a video file. */
export function matchCardVideoSupported(): boolean {
  if (
    typeof HTMLCanvasElement === "undefined" ||
    typeof HTMLCanvasElement.prototype.captureStream !== "function"
  ) {
    return false;
  }
  return webCodecsVideoSupported() || pickVideoMime(false) !== null;
}

// --- WebM duration fix -----------------------------------------------------
// Chrome's MediaRecorder writes WebM files without a Duration element
// (and without Cues), so players that read the duration from the header —
// notably Android's stock video player — cannot tell how long the clip is
// and fall back to estimating it from the frame count, which comes out
// around 3s for this card. The recording itself is complete: the frames
// span the whole animation. This rewrites the header with the real
// duration (Segment > Info > Duration); only header bytes change, the
// media data is untouched. It fails open: any unexpected structure returns
// the original blob unchanged.

function readEbmlId(buf: Uint8Array, pos: number): { id: number; len: number } | null {
  if (pos >= buf.length) return null;
  const b = buf[pos]!;
  const len = b & 0x80 ? 1 : b & 0x40 ? 2 : b & 0x20 ? 3 : 4;
  if (pos + len > buf.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + buf[pos + i]!;
  return { id, len };
}

function readEbmlVint(
  buf: Uint8Array,
  pos: number,
): { value: number; len: number; unknown: boolean } | null {
  if (pos >= buf.length) return null;
  const b = buf[pos]!;
  let mask = 0x80;
  let len = 1;
  while (len <= 8 && !(b & mask)) {
    mask >>= 1;
    len++;
  }
  if (len > 8 || pos + len > buf.length) return null;
  let value = b & (mask - 1);
  for (let i = 1; i < len; i++) value = value * 256 + buf[pos + i]!;
  return { value, len, unknown: value === Math.pow(2, 7 * len) - 1 };
}

function encodeEbmlVint(value: number, minLen = 1): Uint8Array | null {
  let len = minLen;
  while (value > Math.pow(2, 7 * len) - 2) len++;
  if (len > 8) return null;
  const out = new Uint8Array(len);
  let v = value;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  out[0]! |= 1 << (8 - len);
  return out;
}

function concatBytes(...arrs: Uint8Array[]): Uint8Array {
  const total = arrs.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  try {
    const buf = new Uint8Array(await blob.arrayBuffer());
    // EBML header.
    let pos = 0;
    const ebml = readEbmlId(buf, pos);
    if (!ebml || ebml.id !== 0x1a45dfa3) return blob;
    const ebmlSize = readEbmlVint(buf, pos + ebml.len);
    if (!ebmlSize || ebmlSize.unknown) return blob;
    const ebmlEnd = pos + ebml.len + ebmlSize.len + ebmlSize.value;
    // Segment.
    pos = ebmlEnd;
    const seg = readEbmlId(buf, pos);
    if (!seg || seg.id !== 0x18538067) return blob;
    const segSize = readEbmlVint(buf, pos + seg.len);
    if (!segSize) return blob;
    const segHeaderLen = seg.len + segSize.len;
    const segContentStart = pos + segHeaderLen;
    const segEnd = segSize.unknown ? buf.length : segContentStart + segSize.value;
    // Walk the Segment children to find Info.
    let p = segContentStart;
    let infoPos = -1;
    let infoSize: { value: number; len: number; unknown: boolean } | null = null;
    let infoHeaderLen = 0;
    while (p < segEnd) {
      const el = readEbmlId(buf, p);
      const sz = el ? readEbmlVint(buf, p + el.len) : null;
      if (!el || !sz) return blob;
      if (el.id === 0x1549a966) {
        infoPos = p;
        infoSize = sz;
        infoHeaderLen = el.len + sz.len;
        break;
      }
      if (sz.unknown) return blob; // cannot skip an unknown-size element
      p += el.len + sz.len + sz.value;
    }
    if (infoPos < 0 || !infoSize || infoSize.unknown) return blob;
    const infoContentStart = infoPos + infoHeaderLen;
    const infoContentEnd = infoContentStart + infoSize.value;
    // Walk the Info children: TimecodeScale + an existing Duration.
    let scale = 1000000;
    let durPos = -1;
    let durSize: { value: number; len: number; unknown: boolean } | null = null;
    let durHeaderLen = 0;
    let insertAt = infoContentStart;
    p = infoContentStart;
    while (p < infoContentEnd) {
      const el = readEbmlId(buf, p);
      const sz = el ? readEbmlVint(buf, p + el.len) : null;
      if (!el || !sz || sz.unknown) break;
      if (el.id === 0x2ad7b1) {
        // TimecodeScale
        scale = 0;
        for (let i = 0; i < sz.value; i++) scale = scale * 256 + buf[p + el.len + sz.len + i]!;
        insertAt = p + el.len + sz.len + sz.value; // insert right after it
      } else if (el.id === 0x4489) {
        // Duration
        durPos = p;
        durSize = sz;
        durHeaderLen = el.len + sz.len;
      }
      p += el.len + sz.len + sz.value;
    }
    const durationValue = (durationMs * 1e6) / scale;
    if (durPos >= 0 && durSize && (durSize.value === 4 || durSize.value === 8)) {
      // Overwrite the existing Duration in place.
      const out = buf.slice();
      const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
      if (durSize.value === 8) dv.setFloat64(durPos + durHeaderLen, durationValue);
      else dv.setFloat32(durPos + durHeaderLen, durationValue);
      return new Blob([new Uint8Array(out)], { type: blob.type });
    }
    // Insert a new Duration element (ID 0x4489, size 8, float64).
    const durEl = new Uint8Array(11);
    durEl[0] = 0x44;
    durEl[1] = 0x89;
    durEl[2] = 0x88; // size vint: 8
    new DataView(durEl.buffer).setFloat64(3, durationValue);
    const newInfoContent = concatBytes(
      buf.slice(infoContentStart, insertAt),
      durEl,
      buf.slice(insertAt, infoContentEnd),
    );
    const newInfoSize = encodeEbmlVint(newInfoContent.length, infoSize.len);
    if (!newInfoSize) return blob;
    const newInfo = concatBytes(
      buf.slice(infoPos, infoPos + infoHeaderLen - infoSize.len),
      newInfoSize,
      newInfoContent,
    );
    const delta = newInfo.length - (infoHeaderLen + infoSize.value);
    let out = concatBytes(buf.slice(0, infoPos), newInfo, buf.slice(infoContentEnd));
    if (!segSize.unknown && delta !== 0) {
      const newSegSize = encodeEbmlVint(segSize.value + delta, segSize.len);
      if (!newSegSize) return blob;
      out = concatBytes(
        out.slice(0, pos),
        buf.slice(pos, pos + seg.len),
        newSegSize,
        out.slice(pos + segHeaderLen),
      );
    }
    return new Blob([new Uint8Array(out)], { type: blob.type });
  } catch {
    return blob;
  }
}

// --- WebM seek index (Cues + SeekHead) ---------------------------------------
// Chrome's MediaRecorder also omits the Cues index (and any SeekHead), so
// even with a Duration in the header, Android gallery apps — which derive
// the length from the index (Samsung Gallery / Google Photos via
// MediaMetadataRetriever / stagefright) — still fall back to estimating it
// from the frame count and show ~3s, while Chrome's own player (which reads
// the Duration) shows the real 10s. This rebuilds the file the way a proper
// muxer would: a SeekHead up front (Info, Tracks, Cues), the Duration-fixed
// Info/Tracks, the recorded Clusters copied verbatim, and a Cues element
// appended at the end with one entry per Cluster that holds a video
// keyframe (a cue pointing at a mid-GOP block makes players fail to decode
// on seek, so non-keyframe clusters get no cue). No re-encode: only header
// bytes change, the media data is untouched. It fails open: any unexpected
// structure returns the Duration-fixed blob unchanged.

function encodeEbmlUint(value: number): Uint8Array {
  let len = 1;
  while (value >= 256 ** len) len++;
  const out = new Uint8Array(len);
  let v = value;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return out;
}

function ebmlElement(id: Uint8Array, content: Uint8Array): Uint8Array | null {
  const size = encodeEbmlVint(content.length);
  if (!size) return null;
  return concatBytes(id, size, content);
}

interface WebmClusterInfo {
  /** Offset of the Cluster element, relative to the Segment data start. */
  offset: number;
  /** Cluster Timestamp, in TimecodeScale units. */
  time: number;
  /** First BlockGroup/SimpleBlock offset per track, relative to the Cluster data start. */
  firstBlockByTrack: Map<number, number>;
  /** Offset of the first video-keyframe BlockGroup/SimpleBlock in this
      cluster, relative to the Cluster data start; null when the cluster
      holds no video keyframe. */
  videoKeyframePos: number | null;
}

function vp9IsKeyframe(frame: Uint8Array): boolean {
  // VP9 uncompressed header, bits read MSB-first: 2-bit frame marker (must
  // be 2), two profile bits, show_existing_frame, then frame_type (0 = key).
  // Verified against ffprobe: the keyframe starts 0x82, interframes 0x86 —
  // the frame_type bit is bit 2 (0x04), not bit 3.
  if (frame.length < 1) return false;
  let bitPos = 0;
  const readBit = (): number => {
    const byte = frame[bitPos >> 3];
    if (byte === undefined) return -1;
    const bit = (byte >> (7 - (bitPos & 7))) & 1;
    bitPos++;
    return bit;
  };
  const readBits = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const b = readBit();
      if (b < 0) return -1;
      v = (v << 1) | b;
    }
    return v;
  };
  if (readBits(2) !== 2) return false;
  readBits(2); // profile_low_bit + profile_high_bit
  if (readBits(1) === 1) return false; // show_existing_frame
  return readBits(1) === 0; // frame_type: 0 = keyframe
}

function vp8IsKeyframe(frame: Uint8Array): boolean {
  // VP8 frame header is LSB-first: bit 0 of the first byte is the frame
  // type (0 = keyframe).
  return frame.length >= 1 && (frame[0]! & 0x01) === 0;
}

function parseWebmVideoTrack(
  buf: Uint8Array,
  tracksStart: number,
  tracksEnd: number,
): { track: number; codec: "vp9" | "vp8" } | null {
  // Tracks -> TrackEntry -> TrackNumber (0xD7), TrackType (0x83, 1 = video),
  // CodecID (0x86, "V_VP9" / "V_VP8").
  const hdr = readEbmlId(buf, tracksStart);
  const sz = hdr ? readEbmlVint(buf, tracksStart + hdr.len) : null;
  if (!hdr || !sz || hdr.id !== 0x1654ae6b || sz.unknown) return null;
  let p = tracksStart + hdr.len + sz.len;
  while (p < tracksEnd) {
    const el = readEbmlId(buf, p);
    const esz = el ? readEbmlVint(buf, p + el.len) : null;
    if (!el || !esz || esz.unknown) return null;
    const contentStart = p + el.len + esz.len;
    const contentEnd = Math.min(contentStart + esz.value, tracksEnd);
    if (el.id === 0xae) {
      let num = -1;
      let type = -1;
      let codec = "";
      let q = contentStart;
      while (q < contentEnd) {
        const cel = readEbmlId(buf, q);
        const csz = cel ? readEbmlVint(buf, q + cel.len) : null;
        if (!cel || !csz || csz.unknown) break;
        const cContent = q + cel.len + csz.len;
        if (cel.id === 0xd7 || cel.id === 0x83) {
          let v = 0;
          for (let i = 0; i < csz.value; i++) v = v * 256 + buf[cContent + i]!;
          if (cel.id === 0xd7) num = v;
          else type = v;
        } else if (cel.id === 0x86) {
          codec = String.fromCharCode(...buf.slice(cContent, cContent + csz.value));
        }
        q = cContent + csz.value;
      }
      if (num >= 0 && type === 1) {
        if (codec === "V_VP9") return { track: num, codec: "vp9" };
        if (codec === "V_VP8") return { track: num, codec: "vp8" };
        return null;
      }
    }
    p = contentEnd;
  }
  return null;
}

const WEBM_SEGMENT_LEVEL_IDS = new Set([0x1f43b675, 0x1c53bb6b, 0x1254c367, 0xec, 0x114d9b74]);

function scanWebmClusters(
  buf: Uint8Array,
  segDataStart: number,
  segEnd: number,
  videoTrack: number,
  videoCodec: "vp9" | "vp8",
): { clusters: WebmClusterInfo[]; clustersEnd: number } | null {
  const isKeyframe =
    videoCodec === "vp9" ? vp9IsKeyframe : vp8IsKeyframe;
  const clusters: WebmClusterInfo[] = [];
  let p = segDataStart;
  while (p < segEnd) {
    const el = readEbmlId(buf, p);
    const sz = el ? readEbmlVint(buf, p + el.len) : null;
    if (!el || !sz) return null;
    const contentStart = p + el.len + sz.len;
    const contentEnd = sz.unknown ? segEnd : Math.min(contentStart + sz.value, segEnd);
    if (el.id === 0x1f43b675) {
      // Cluster (unknown size): walk its children until the next
      // Segment-level element or the end of the file.
      const info: WebmClusterInfo = {
        offset: p - segDataStart,
        time: 0,
        firstBlockByTrack: new Map(),
        videoKeyframePos: null,
      };
      let q = contentStart;
      let timeFound = false;
      while (q < contentEnd) {
        const cel = readEbmlId(buf, q);
        const csz = cel ? readEbmlVint(buf, q + cel.len) : null;
        if (!cel || !csz) break;
        if (WEBM_SEGMENT_LEVEL_IDS.has(cel.id)) break;
        if (csz.unknown) break;
        const cContent = q + cel.len + csz.len;
        const cEnd = Math.min(cContent + csz.value, contentEnd);
        if (cel.id === 0xe7) {
          // Timestamp
          let t = 0;
          for (let i = 0; i < csz.value; i++) t = t * 256 + buf[cContent + i]!;
          info.time = t;
          timeFound = true;
        } else if (cel.id === 0xa0 || cel.id === 0xa3) {
          // BlockGroup or SimpleBlock: the track number vint sits at the
          // start of the Block's content (for a BlockGroup, the Block is
          // its first child). The frame data follows the track vint, the
          // 2-byte timecode and the 1-byte flags — when the block is not
          // laced (flags & 0x06 === 0).
          let track = -1;
          let frameStart = -1;
          let frameEnd = -1;
          if (cel.id === 0xa3) {
            const tv = readEbmlVint(buf, cContent);
            if (tv) {
              track = tv.value;
              frameStart = cContent + tv.len + 2 + 1;
              frameEnd = cEnd;
            }
          } else {
            const bel = readEbmlId(buf, cContent);
            const bsz = bel ? readEbmlVint(buf, cContent + bel.len) : null;
            if (bel && bsz && bel.id === 0xa1 && !bsz.unknown) {
              const tv = readEbmlVint(buf, cContent + bel.len + bsz.len);
              if (tv) {
                track = tv.value;
                frameStart = cContent + bel.len + bsz.len + tv.len + 2 + 1;
                frameEnd = cContent + bel.len + bsz.len + bsz.value;
              }
            }
          }
          if (track >= 0 && !info.firstBlockByTrack.has(track)) {
            info.firstBlockByTrack.set(track, q - contentStart);
          }
          if (
            track === videoTrack &&
            info.videoKeyframePos === null &&
            frameStart >= 0 &&
            frameStart < frameEnd
          ) {
            const flags = buf[frameStart - 1]!;
            if ((flags & 0x06) === 0 && isKeyframe(buf.subarray(frameStart, frameEnd))) {
              info.videoKeyframePos = q - contentStart;
            }
          }
        }
        q = cEnd;
      }
      if (q < segEnd) {
        const next = readEbmlId(buf, q);
        if (!next || !WEBM_SEGMENT_LEVEL_IDS.has(next.id)) return null;
      }
      if (timeFound) clusters.push(info);
      p = q;
    } else {
      if (sz.unknown) return null;
      p = contentEnd;
    }
  }
  return { clusters, clustersEnd: p };
}

function buildWebmCues(
  clusters: WebmClusterInfo[],
  videoTrack: number,
): Uint8Array | null {
  const cuePoints: Uint8Array[] = [];
  for (const c of clusters) {
    // A cue must point at a video keyframe: seeking to a mid-GOP block
    // makes players fail to decode (MEDIA_ERR_DECODE). Clusters without a
    // video keyframe get no cue — players seek to the previous cue and
    // decode forward, which works.
    if (c.videoKeyframePos === null) continue;
    if (c.firstBlockByTrack.size === 0) continue;
    const parts: Uint8Array[] = [];
    const cueTime = ebmlElement(new Uint8Array([0xb3]), encodeEbmlUint(c.time));
    if (!cueTime) return null;
    parts.push(cueTime);
    for (const [track, relPos] of c.firstBlockByTrack) {
      const pos = track === videoTrack ? c.videoKeyframePos : relPos;
      const cueTrack = ebmlElement(new Uint8Array([0xf7]), encodeEbmlUint(track));
      const cueClusterPos = ebmlElement(
        new Uint8Array([0xf1]),
        encodeEbmlUint(c.offset),
      );
      const cueRelPos = ebmlElement(new Uint8Array([0xf0]), encodeEbmlUint(pos));
      if (!cueTrack || !cueClusterPos || !cueRelPos) return null;
      const positions = ebmlElement(
        new Uint8Array([0xb7]),
        concatBytes(cueTrack, cueClusterPos, cueRelPos),
      );
      if (!positions) return null;
      parts.push(positions);
    }
    const cuePoint = ebmlElement(new Uint8Array([0xbb]), concatBytes(...parts));
    if (!cuePoint) return null;
    cuePoints.push(cuePoint);
  }
  if (cuePoints.length === 0) return null;
  return ebmlElement(
    new Uint8Array([0x1c, 0x53, 0xbb, 0x6b]),
    concatBytes(...cuePoints),
  );
}

function buildWebmSeekHead(
  entries: { id: number; position: number }[],
): Uint8Array | null {
  // Fixed 17-byte Seek entries (4-byte SeekPosition values) so the
  // SeekHead size is deterministic and positions can be computed in one pass.
  const seeks: Uint8Array[] = [];
  for (const e of entries) {
    const idBytes = new Uint8Array(4);
    new DataView(idBytes.buffer).setUint32(0, e.id);
    const seekId = ebmlElement(new Uint8Array([0x53, 0xab]), idBytes);
    const posBytes = new Uint8Array(4);
    new DataView(posBytes.buffer).setUint32(0, e.position);
    const seekPos = ebmlElement(new Uint8Array([0x53, 0xac]), posBytes);
    if (!seekId || !seekPos) return null;
    const seek = ebmlElement(
      new Uint8Array([0x4d, 0xbb]),
      concatBytes(seekId, seekPos),
    );
    if (!seek) return null;
    seeks.push(seek);
  }
  return ebmlElement(
    new Uint8Array([0x11, 0x4d, 0x9b, 0x74]),
    concatBytes(...seeks),
  );
}

async function fixWebmForAndroid(blob: Blob, durationMs: number): Promise<Blob> {
  const withDuration = await fixWebmDuration(blob, durationMs);
  try {
    const buf = new Uint8Array(await withDuration.arrayBuffer());
    // EBML header + Segment (unknown size, so appending is safe).
    let pos = 0;
    const ebml = readEbmlId(buf, pos);
    if (!ebml || ebml.id !== 0x1a45dfa3) return withDuration;
    const ebmlSize = readEbmlVint(buf, pos + ebml.len);
    if (!ebmlSize || ebmlSize.unknown) return withDuration;
    const ebmlEnd = pos + ebml.len + ebmlSize.len + ebmlSize.value;
    pos = ebmlEnd;
    const seg = readEbmlId(buf, pos);
    if (!seg || seg.id !== 0x18538067) return withDuration;
    const segSize = readEbmlVint(buf, pos + seg.len);
    if (!segSize || !segSize.unknown) return withDuration;
    const segHeaderLen = seg.len + segSize.len;
    const segDataStart = pos + segHeaderLen;
    const segEnd = buf.length;
    // The recorded layout must be exactly Info, Tracks, Clusters — anything
    // else (an existing SeekHead/Cues, stray elements) fails open.
    let p = segDataStart;
    let infoStart = -1;
    let infoEnd = -1;
    let tracksStart = -1;
    let tracksEnd = -1;
    let firstClusterPos = -1;
    let seen = 0;
    while (p < segEnd) {
      const el = readEbmlId(buf, p);
      const sz = el ? readEbmlVint(buf, p + el.len) : null;
      if (!el || !sz) return withDuration;
      const contentStart = p + el.len + sz.len;
      const contentEnd = sz.unknown ? segEnd : Math.min(contentStart + sz.value, segEnd);
      if (el.id === 0x1549a966 && seen === 0) {
        infoStart = p;
        infoEnd = contentEnd;
      } else if (el.id === 0x1654ae6b && seen === 1) {
        tracksStart = p;
        tracksEnd = contentEnd;
      } else if (el.id === 0x1f43b675 && seen === 2) {
        firstClusterPos = p;
        break;
      } else {
        return withDuration;
      }
      if (sz.unknown) return withDuration;
      seen++;
      p = contentEnd;
    }
    if (infoStart < 0 || tracksStart < 0 || firstClusterPos < 0) return withDuration;
    if (firstClusterPos !== tracksEnd) return withDuration;
    const video = parseWebmVideoTrack(buf, tracksStart, tracksEnd);
    if (!video) return withDuration;
    const scanned = scanWebmClusters(buf, segDataStart, segEnd, video.track, video.codec);
    if (!scanned || scanned.clusters.length === 0) return withDuration;
    if (scanned.clustersEnd !== segEnd) return withDuration;
    const info = buf.slice(infoStart, infoEnd);
    const tracks = buf.slice(tracksStart, tracksEnd);
    const clustersBytes = buf.slice(firstClusterPos, segEnd);
    const clustersSize = clustersBytes.length;
    // New layout: SeekHead (56 bytes) + Info + Tracks + Clusters + Cues.
    // Cluster offsets shift by the SeekHead size.
    const SEEK_HEAD_LEN = 56;
    const shifted = scanned.clusters.map((c) => ({
      ...c,
      offset: c.offset + SEEK_HEAD_LEN,
    }));
    const cues = buildWebmCues(shifted, video.track);
    if (!cues) return withDuration;
    const infoPos = SEEK_HEAD_LEN;
    const tracksPos = SEEK_HEAD_LEN + info.length;
    const cuesPos = SEEK_HEAD_LEN + info.length + tracks.length + clustersSize;
    const seekHead = buildWebmSeekHead([
      { id: 0x1549a966, position: infoPos },
      { id: 0x1654ae6b, position: tracksPos },
      { id: 0x1c53bb6b, position: cuesPos },
    ]);
    if (!seekHead || seekHead.length !== SEEK_HEAD_LEN) return withDuration;
    const out = concatBytes(
      buf.slice(0, segDataStart),
      seekHead,
      info,
      tracks,
      clustersBytes,
      cues,
    );
    return new Blob([new Uint8Array(out)], { type: withDuration.type });
  } catch {
    return withDuration;
  }
}

// --- MP4 duration patch (MediaRecorder fallback only) -----------------------
// A MediaRecorder MP4 can carry zero durations in mvhd/tkhd/mdhd
// (Chrome's fragmented MP4 does), which makes header-reading players
// report 0s or fall back to a fragment scan. This patches those
// duration fields in place with the real length — media bytes
// untouched, same approach as the Muse app's fixMp4Metadata. It
// only patches missing/implausibly short durations; a track that
// already carries a sane duration is left alone. Fails open: any
// unexpected structure returns null and the caller keeps the blob.

function fixMp4Metadata(buf: Uint8Array, durationMs: number): Uint8Array | null {
  const out = buf.slice();
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const containers = new Set(["moov", "trak", "mdia", "edts", "mvex"]);
  type Box = { type: string; start: number; contentStart: number; end: number };
  const boxes: Box[] = [];

  const walk = (start: number, end: number): boolean => {
    let pos = start;
    while (pos + 8 <= end) {
      let size = dv.getUint32(pos);
      const type = String.fromCharCode(
        out[pos + 4] ?? 0,
        out[pos + 5] ?? 0,
        out[pos + 6] ?? 0,
        out[pos + 7] ?? 0,
      );
      let headerLen = 8;
      if (size === 1) {
        if (pos + 16 > end) return false;
        size = dv.getUint32(pos + 8) * 4294967296 + dv.getUint32(pos + 12);
        headerLen = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < headerLen || pos + size > end) return false;
      const box: Box = { type, start: pos, contentStart: pos + headerLen, end: pos + size };
      boxes.push(box);
      if (containers.has(type) && !walk(box.contentStart, box.end)) return false;
      pos += size;
    }
    return pos === end;
  };
  if (!walk(0, out.length)) return null;

  const readUint = (offset: number, len: number): number =>
    len === 8
      ? dv.getUint32(offset) * 4294967296 + dv.getUint32(offset + 4)
      : dv.getUint32(offset);
  const writeUint = (offset: number, len: number, value: number) => {
    if (len === 8) {
      dv.setUint32(offset, Math.floor(value / 4294967296));
      dv.setUint32(offset + 4, value % 4294967296);
    } else {
      dv.setUint32(offset, value);
    }
  };
  const patchDuration = (offset: number, len: number, timescale: number) => {
    if (timescale <= 0 || offset + len > out.length) return;
    const expected = Math.round((durationMs / 1000) * timescale);
    const existing = readUint(offset, len);
    if (existing === 0 || existing < expected / 2) writeUint(offset, len, expected);
  };

  const mvhd = boxes.find((box) => box.type === "mvhd");
  if (!mvhd) return null;
  const mvhdVersion = out[mvhd.contentStart] ?? 0;
  const movieTimescale = dv.getUint32(mvhd.contentStart + (mvhdVersion === 1 ? 20 : 12));

  for (const box of boxes) {
    const version = out[box.contentStart] ?? 0;
    if (box.type === "mvhd" || box.type === "mdhd") {
      const timescaleOffset = box.contentStart + (version === 1 ? 20 : 12);
      const timescale = dv.getUint32(timescaleOffset);
      patchDuration(timescaleOffset + 4, version === 1 ? 8 : 4, timescale);
    } else if (box.type === "tkhd") {
      const durationOffset = box.contentStart + (version === 1 ? 28 : 20);
      patchDuration(durationOffset, version === 1 ? 8 : 4, movieTimescale);
    } else if (box.type === "mehd") {
      patchDuration(box.contentStart + 4, version === 1 ? 8 : 4, movieTimescale);
    } else if (box.type === "elst") {
      const entryCount = dv.getUint32(box.contentStart + 4);
      const entryLen = version === 1 ? 20 : 12;
      const durationLen = version === 1 ? 8 : 4;
      for (let i = 0; i < entryCount; i++) {
        const entryStart = box.contentStart + 8 + i * entryLen;
        if (entryStart + entryLen > box.end) break;
        const mediaTime = readUint(entryStart + durationLen, durationLen);
        // 0xffff… media_time is an empty edit; leave it alone.
        if (mediaTime !== Math.pow(2, 8 * durationLen) - 1) {
          patchDuration(entryStart, durationLen, movieTimescale);
        }
      }
    }
  }
  return out;
}

async function fixMp4Duration(blob: Blob, durationMs: number): Promise<Blob> {
  try {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const fixed = fixMp4Metadata(buf, durationMs);
    if (!fixed) return blob;
    return new Blob([new Uint8Array(fixed)], { type: blob.type });
  } catch {
    return blob;
  }
}

/**
 * MediaRecorder engine (fallback). Same canvas + sound mix as before,
 * but the recorder now reports errors instead of truncating silently,
 * and the tab-hidden state is reported so the UI can warn that the
 * file may be short: MediaRecorder timestamps frames as they arrive,
 * so a throttled tab really does lose frames here (unlike the
 * WebCodecs engine, which catches up). WebM gets the Duration +
 * Cues rebuild; MP4 gets its duration fields patched in place.
 */
async function recordMatchCardVideoMediaRecorder(
  data: MatchCardData,
  format: MatchCardFormat,
  onProgress: ((progress: number) => void) | undefined,
  sounds: MatchCardSounds | null | undefined,
): Promise<MatchCardVideoResult> {
  const wantsSound = Boolean(
    sounds && (sounds.heroLineUrl || sounds.patronLineUrl || sounds.themeUrl),
  );
  const mime = pickVideoMime(wantsSound) ?? pickVideoMime(false);
  if (!mime || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
    throw new Error("Este navegador não grava vídeo do card. Baixa o PNG do frame final.");
  }
  const prepared = await prepareMatchCard(data);
  const { w, h } = MATCH_CARD_SIZES[format];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  drawMatchCardFrame(canvas, prepared, 0);
  const canvasStream = canvas.captureStream(VIDEO_FPS);

  // Mix the sounds into the recording through WebAudio. Decoding
  // happens before the recorder starts; the sounds are then
  // scheduled 100ms ahead on the audio clock and the animation
  // clock is anchored to that same instant, so voice and picture
  // share one t=0 in the file. Any audio failure falls back to
  // the silent card instead of failing the download.
  let audioCtx: AudioContext | null = null;
  let scheduled: { totalMs: number; stop: () => void } | null = null;
  let stream: MediaStream = canvasStream;
  if (wantsSound) {
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        await audioCtx.resume().catch(() => {});
        const decoded = await decodeMatchCardSounds(audioCtx, sounds);
        if (decoded) {
          const destination = audioCtx.createMediaStreamDestination();
          const run = scheduleDecodedSounds(
            audioCtx,
            destination,
            decoded,
            audioCtx.currentTime + 0.1,
          );
          scheduled = { totalMs: decoded.totalMs, stop: run.stop };
          stream = new MediaStream([
            ...canvasStream.getVideoTracks(),
            ...destination.stream.getAudioTracks(),
          ]);
        }
      }
    } catch {
      scheduled = null;
      stream = canvasStream;
    }
  }
  const totalMs = scheduled ? scheduled.totalMs : SILENT_TOTAL_MS;

  let hiddenDuringRecording = false;
  const onVisibility = () => {
    if (document.hidden) hiddenDuringRecording = true;
  };
  document.addEventListener("visibilitychange", onVisibility);
  try {
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: VIDEO_BITRATE,
      ...(scheduled ? { audioBitsPerSecond: AUDIO_BITRATE } : {}),
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    // An encoder error used to truncate the file silently (no
    // handler at all); now it rejects the recording outright.
    const recorderError = new Promise<never>((_resolve, reject) => {
      recorder.onerror = (event) => {
        const err = (event as ErrorEvent).error;
        reject(
          new Error(
            `A gravação do vídeo falhou (${err instanceof Error ? err.message : "erro do codificador"}). Tenta de novo.`,
          ),
        );
      };
    });
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start(100);
    // The sounds were scheduled 100ms ahead; anchor the animation to
    // the same t=0 (the recorder captures the first frame meanwhile).
    const start = performance.now() + (scheduled ? 100 : 0);
    // Interval-driven (not requestAnimationFrame): some webviews throttle
    // rAF, which would stall the recording; captureStream samples the
    // canvas as it changes either way. Frames past the animation's end
    // hold the finished card while the last line finishes.
    let timer = 0;
    const drawLoop = new Promise<void>((resolve) => {
      timer = window.setInterval(() => {
        const elapsed = performance.now() - start;
        drawMatchCardFrame(canvas, prepared, Math.max(0, elapsed));
        onProgress?.(clamp01(elapsed / totalMs));
        if (elapsed >= totalMs) {
          window.clearInterval(timer);
          resolve();
        }
      }, VIDEO_FRAME_MS);
    });
    try {
      await Promise.race([drawLoop, recorderError]);
    } catch (e) {
      window.clearInterval(timer);
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // already stopped
        }
      }
      throw e;
    }
    drawMatchCardFrame(canvas, prepared, MATCH_CARD_DURATION_MS);
    recorder.stop();
    await stopped;
    const type = mime.split(";")[0] ?? "video/webm";
    let blob = new Blob(chunks, { type });
    if (type === "video/webm") {
      // Chrome's MediaRecorder omits Duration and the Cues index from WebM,
      // so Android gallery apps read only ~3s. Inject the real duration and
      // a proper SeekHead + Cues index.
      blob = await fixWebmForAndroid(blob, totalMs);
    } else if (type === "video/mp4") {
      // Fragmented MP4 with zero durations in the header: patch them
      // in place so header-reading players see the real length.
      blob = await fixMp4Duration(blob, totalMs);
    }
    return {
      blob,
      ext: type === "video/mp4" ? "mp4" : "webm",
      withSound: Boolean(scheduled),
      engine: "mediarecorder",
      hiddenDuringRecording,
    };
  } finally {
    document.removeEventListener("visibilitychange", onVisibility);
    scheduled?.stop();
    if (audioCtx) void audioCtx.close().catch(() => {});
    stream.getTracks().forEach((track) => track.stop());
    canvasStream.getTracks().forEach((track) => track.stop());
  }
}

/**
 * Records one full animation cycle as a video file, mixing in the
 * patron and hero voice lines and the background theme when given, on
 * the same timeline as the preview. Takes the animation's real time
 * plus the closing hold (longer when a line is still playing);
 * onProgress receives 0..1. `withSound` reports whether the sounds
 * actually made it into the file.
 *
 * Engine choice: WebCodecs (VideoEncoder H.264 + AudioEncoder AAC,
 * muxed to a faststart MP4 by mp4-muxer) where the browser supports
 * it — with sound that also requires AudioEncoder, so Safari 16.4–25
 * (video-only WebCodecs) records with sound through the MediaRecorder
 * fallback instead. Any WebCodecs failure (unsupported codec,
 * encoder error) falls back to MediaRecorder rather than failing
 * the download; only when both engines are unavailable does it
 * throw. `engine` and `hiddenDuringRecording` in the result tell
 * the UI what happened.
 */
export async function recordMatchCardVideo(
  data: MatchCardData,
  format: MatchCardFormat,
  onProgress?: (progress: number) => void,
  sounds?: MatchCardSounds | null,
): Promise<MatchCardVideoResult> {
  const wantsSound = Boolean(
    sounds && (sounds.heroLineUrl || sounds.patronLineUrl || sounds.themeUrl),
  );
  if (webCodecsVideoSupported() && (!wantsSound || webCodecsAudioSupported())) {
    try {
      return await recordMatchCardVideoWebCodecs(data, format, onProgress, sounds);
    } catch (e) {
      // Encoder/config failure: fall through to MediaRecorder
      // instead of failing the download. The fallback still
      // produces a file (WebM+fix, or MP4 with patched durations).
      console.warn("[matchCard] WebCodecs recording failed, falling back to MediaRecorder:", e);
    }
  }
  return recordMatchCardVideoMediaRecorder(data, format, onProgress, sounds);
}
