// Share-card renderer: draws the selected game onto a canvas at export
// resolution. Images come from direct Steam CDN URLs (which send
// Access-Control-Allow-Origin: *), loaded with crossOrigin="anonymous",
// so the canvas stays untainted and toBlob/download/share work.

export type CardFormat = "retrato" | "story" | "quadrado";
export type CardTheme = "steam" | "verde" | "lab";

export const CARD_SIZES: Record<CardFormat, { w: number; h: number; label: string }> = {
  retrato: { w: 1080, h: 1350, label: "Retrato 4:5" },
  story: { w: 1080, h: 1920, label: "Story 9:16" },
  quadrado: { w: 1080, h: 1080, label: "Quadrado 1:1" },
};

interface Palette {
  bg: string;
  accent: string;
  accent2: string;
  chip: string;
}

const PALETTES: Record<CardTheme, Palette> = {
  steam: { bg: "#0b1220", accent: "#66c0f4", accent2: "#a4d007", chip: "rgba(19,28,46,0.82)" },
  verde: { bg: "#0a1408", accent: "#a4d007", accent2: "#66c0f4", chip: "rgba(16,28,14,0.82)" },
  lab: { bg: "#140b22", accent: "#c084fc", accent2: "#f472b6", chip: "rgba(30,16,48,0.82)" },
};

export interface CardStat {
  value: string;
  label: string;
}

export interface CardData {
  headline: string;
  personaName: string;
  /** True when this game is being played right now ("jogando agora" line). */
  playing: boolean;
  gameName: string;
  genres: string[];
  stats: CardStat[];
  footer: string;
  footerRight?: string;
  heroUrl: string | null;
  capsuleUrl: string | null;
  /** Custom background art (user-supplied Deadlock poster); wins over the capsule. */
  backgroundUrl?: string | null;
  avatarUrl: string | null;
  /** Top heroes (Deadlock), drawn as a ranked row of portrait panels. */
  topHeroes?: {
    name: string;
    line: string;
    imageUrl: string | null;
  }[] | null;
  /** Top shop items (Deadlock), drawn as a ranked row of icon chips. */
  topItems?: {
    name: string;
    line: string;
    /** Shop category, tints the chip: spirit / weapon / vitality. */
    slotType: string | null;
    imageUrl: string | null;
  }[] | null;
  /** Recorded matches the all-time item counts cover, named in the row label. */
  topItemsMatchesCovered?: number;
  /**
   * Wins per patron (Deadlock), drawn as a versus chip: Hidden King
   * (Amber side) against Archmother (Sapphire side).
   */
  patrons?: {
    hiddenKing: { matches: number; wins: number };
    archmother: { matches: number; wins: number };
  } | null;
  /**
   * Recent form (Deadlock): wins over the last recorded matches, drawn
   * as a strip with the win/loss sequence (oldest first, most recent
   * last) between the patrons chip and the stat chips.
   */
  recentForm?: {
    matches: number;
    wins: number;
    results: boolean[];
  } | null;
}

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

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  focusY = 0.5,
) {
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) * focusY, dw, dh);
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

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) {
    // If words remain unplaced, ellipsize the last line.
    const placed = lines.join(" ").split(/\s+/).filter(Boolean).length + line.split(/\s+/).length;
    lines.push(placed < words.length ? `${line}…` : line);
  }
  return lines;
}

export async function drawCard(
  canvas: HTMLCanvasElement,
  data: CardData,
  format: CardFormat,
  theme: CardTheme,
): Promise<void> {
  const { w, h } = CARD_SIZES[format];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const pal = PALETTES[theme];
  const pad = 72;

  try {
    await document.fonts.ready;
  } catch {
    // fall back to system fonts
  }
  const topHeroes = (data.topHeroes ?? []).slice(0, 3);
  const topItems = (data.topItems ?? []).slice(0, 3);
  const [background, hero, capsule, avatar, heroImages, itemImages] = await Promise.all([
    loadImage(data.backgroundUrl ?? null),
    loadImage(data.heroUrl),
    loadImage(data.capsuleUrl),
    loadImage(data.avatarUrl),
    Promise.all(topHeroes.map((h) => loadImage(h.imageUrl))),
    Promise.all(topItems.map((item) => loadImage(item.imageUrl))),
  ]);

  // Background art + scrims. A custom background (the user-supplied
  // Deadlock poster) wins; otherwise the vertical capsule cover is the
  // card background (it fits the portrait formats) and the wide hero art
  // is only a fallback for games without a capsule.
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);
  const art = background ?? capsule ?? hero;
  if (art) {
    drawCover(ctx, art, 0, 0, w, h);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(4,8,16,0.55)");
  shade.addColorStop(0.38, "rgba(4,8,16,0.08)");
  shade.addColorStop(0.62, "rgba(4,8,16,0.55)");
  shade.addColorStop(1, pal.bg);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  // Vignette to pull focus to the center art
  const vignette = ctx.createRadialGradient(w / 2, h * 0.42, w * 0.25, w / 2, h * 0.5, w * 0.95);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(2,6,12,0.5)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  // Diagonal accent slashes, top-right
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = pal.accent;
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
  // Accent bar at the very top
  ctx.fillStyle = pal.accent;
  ctx.fillRect(0, 0, w, 10);

  // Headline kicker
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = pal.accent;
  ctx.font = "700 34px 'IBM Plex Mono', monospace";
  const headline = data.headline.toUpperCase();
  ctx.fillText(headline, pad, pad + 34);
  const headlineWidth = ctx.measureText(headline).width;
  ctx.fillStyle = pal.accent2;
  ctx.beginPath();
  ctx.arc(pad + headlineWidth + 30, pad + 22, 11, 0, Math.PI * 2);
  ctx.fill();

  // Bottom block geometry (anchored to the bottom so formats share layout).
  // Deadlock rows stack above the stat chips: recent-form strip, patrons
  // versus chip, then top items, then top heroes. When patrons share the
  // card with heroes (tightest in the square format) the stat chips,
  // title and profile row shrink a little, and with items too the genres
  // line drops, so the profile row never collides with the headline.
  // The recent-form strip squeezes every row a bit more in that case.
  const patrons =
    data.patrons && data.patrons.hiddenKing.matches > 0 && data.patrons.archmother.matches > 0
      ? data.patrons
      : null;
  const recentForm =
    data.recentForm && data.recentForm.matches > 0 && data.recentForm.results.length > 0
      ? data.recentForm
      : null;
  const tight = patrons !== null && topHeroes.length > 0 && format !== "story";
  const crowded = tight && topItems.length > 0;
  const squeezed = tight && recentForm !== null;
  const stats = data.stats.slice(0, 4);
  const statBoxH = squeezed
    ? format === "quadrado"
      ? 128
      : 138
    : tight
      ? format === "quadrado"
        ? 140
        : 150
      : 168;
  const footerY = h - 56;
  const statsY = footerY - 64 - statBoxH;
  const titleMaxWidth = w - pad * 2;

  const recentStripH =
    recentForm === null ? 0 : format === "story" ? 76 : format === "quadrado" ? 56 : 68;
  const recentY = statsY - (format === "quadrado" ? 14 : 20) - recentStripH;
  // Bottom edge the rows above may use: the recent-form strip when it is
  // shown, otherwise the usual gap above the stat chips.
  const aboveStatsY = recentForm ? recentY - (format === "quadrado" ? 12 : 16) : statsY - 24;
  const patronsChipH =
    patrons === null
      ? 0
      : format === "story"
        ? 118
        : format === "quadrado"
          ? squeezed
            ? 80
            : 88
          : squeezed
            ? 96
            : 104;
  const patronsLabelH = patrons === null ? 0 : 40;
  const patronsY = aboveStatsY - patronsChipH;
  const itemsChipH =
    topItems.length === 0
      ? 0
      : format === "story"
        ? 120
        : format === "quadrado"
          ? crowded
            ? squeezed
              ? 80
              : 88
            : 96
          : squeezed
            ? 104
            : 112;
  const itemsLabelH = topItems.length === 0 ? 0 : 40;
  const itemsY = (patrons ? patronsY - patronsLabelH - 16 : aboveStatsY) - itemsChipH;
  const heroRowH =
    topHeroes.length === 0
      ? 0
      : format === "story"
        ? topItems.length > 0
          ? 360
          : 380
        : format === "quadrado"
          ? crowded
            ? squeezed
              ? 104
              : 132
            : tight
              ? 150
              : topItems.length > 0
                ? 132
                : 210
          : crowded
            ? squeezed
              ? 224
              : 268
            : tight
              ? 300
              : topItems.length > 0
                ? 300
                : 340;
  const heroRowBottom =
    topItems.length > 0
      ? itemsY - itemsLabelH - 16
      : patrons
        ? patronsY - patronsLabelH - 16
        : aboveStatsY - 4;
  const heroRowY = heroRowBottom - heroRowH;

  // Game title (shrinks until it fits in 3 lines)
  let titleSize =
    format === "story"
      ? 118
      : tight
        ? format === "quadrado"
          ? squeezed
            ? 62
            : 68
          : squeezed
            ? 80
            : 88
        : format === "quadrado" && topHeroes.length > 0
          ? topItems.length > 0
            ? 76
            : 84
          : topHeroes.length > 0 && topItems.length > 0
            ? 96
            : patrons && topItems.length > 0 && format === "quadrado"
              ? 84
              : 104;
  let titleLines: string[] = [];
  while (titleSize > 52) {
    ctx.font = `900 ${titleSize}px Archivo, system-ui, sans-serif`;
    titleLines = wrapText(ctx, data.gameName, titleMaxWidth, 3);
    const widest = Math.max(...titleLines.map((l) => ctx.measureText(l).width));
    if (widest <= titleMaxWidth && titleLines.length <= 3) break;
    titleSize -= 8;
  }
  const lineHeight = titleSize * 1.04;
  // With heroes (or only items/patrons), the row label sits between
  // title and row.
  const titleBottom =
    topHeroes.length > 0
      ? heroRowY - (tight ? 48 : 64)
      : topItems.length > 0
        ? itemsY - itemsLabelH - 36
        : patrons
          ? patronsY - patronsLabelH - 36
          : recentForm
            ? recentY - 36
            : statsY - 44;
  const titleTop = titleBottom - lineHeight * titleLines.length;
  const showGenres = data.genres.length > 0 && !crowded && !squeezed;

  if (topHeroes.length > 0) {
    ctx.fillStyle = pal.accent2;
    ctx.font = "700 27px 'IBM Plex Mono', monospace";
    const label = topHeroes.length === 1 ? "HERÓI FAVORITO" : `TOP ${topHeroes.length} HERÓIS`;
    ctx.fillText(label, pad, heroRowY - 18);
    const labelW = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    roundRect(ctx, pad + labelW + 20, heroRowY - 27, w - pad * 2 - labelW - 20, 3, 2);
    ctx.fill();

    const gap = 16;
    const cw = Math.min(320, (w - pad * 2 - gap * (topHeroes.length - 1)) / topHeroes.length);
    topHeroes.forEach((heroData, i) => {
      const cx = pad + i * (cw + gap);
      const cy = heroRowY;
      const ch = heroRowH;
      const img = heroImages[i] ?? null;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 12;
      roundRect(ctx, cx, cy, cw, ch, 20);
      ctx.fillStyle = pal.bg;
      ctx.fill();
      ctx.restore();
      ctx.save();
      roundRect(ctx, cx, cy, cw, ch, 20);
      ctx.clip();
      if (img) {
        // Bias the crop upward so faces survive the shorter square row.
        drawCover(ctx, img, cx, cy, cw, ch, 0.22);
      } else {
        ctx.fillStyle = pal.chip;
        ctx.fillRect(cx, cy, cw, ch);
        ctx.fillStyle = "rgba(180,198,220,0.9)";
        ctx.font = "900 96px Archivo, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(heroData.name.slice(0, 1).toUpperCase(), cx + cw / 2, cy + ch / 2);
        ctx.textAlign = "left";
      }
      const fadeH = Math.min(170, ch * 0.62);
      const fade = ctx.createLinearGradient(0, cy + ch - fadeH, 0, cy + ch);
      fade.addColorStop(0, "rgba(4,8,16,0)");
      fade.addColorStop(1, "rgba(4,8,16,0.94)");
      ctx.fillStyle = fade;
      ctx.fillRect(cx, cy + ch - fadeH, cw, fadeH);
      // Rank pill: gold for #1 (the favorite), dark glass for the rest.
      // Short rows (square format with every Deadlock row on) scale the
      // pill and the name block down so they never overlap.
      const shortRow = ch < 125;
      const rankText = i === 0 ? "#1 · FAVORITO" : `#${i + 1}`;
      ctx.font = `700 ${shortRow ? 17 : 24}px 'IBM Plex Mono', monospace`;
      const rankW = ctx.measureText(rankText).width + (shortRow ? 22 : 30);
      ctx.fillStyle = i === 0 ? "#e8b34b" : "rgba(4,8,16,0.72)";
      roundRect(ctx, cx + 16, cy + (shortRow ? 10 : 16), rankW, shortRow ? 28 : 42, shortRow ? 14 : 21);
      ctx.fill();
      ctx.fillStyle = i === 0 ? "#241a02" : "#ffffff";
      ctx.fillText(rankText, cx + (shortRow ? 27 : 31), cy + (shortRow ? 29 : 45));
      // Name + line, shrinking to fit the panel.
      ctx.fillStyle = "#ffffff";
      let nameSize = shortRow ? 28 : 42;
      ctx.font = `900 ${nameSize}px Archivo, system-ui, sans-serif`;
      while (ctx.measureText(heroData.name).width > cw - 36 && nameSize > 26) {
        nameSize -= 3;
        ctx.font = `900 ${nameSize}px Archivo, system-ui, sans-serif`;
      }
      ctx.fillText(heroData.name, cx + 18, cy + ch - (shortRow ? 40 : 52));
      ctx.fillStyle = "rgba(200,216,236,0.95)";
      let lineSize = shortRow ? 19 : 25;
      ctx.font = `600 ${lineSize}px 'IBM Plex Mono', monospace`;
      while (ctx.measureText(heroData.line).width > cw - 36 && lineSize > 17) {
        lineSize -= 2;
        ctx.font = `600 ${lineSize}px 'IBM Plex Mono', monospace`;
      }
      ctx.fillText(heroData.line, cx + 18, cy + ch - (shortRow ? 14 : 18));
      ctx.restore();
      ctx.strokeStyle = i === 0 ? pal.accent : "rgba(255,255,255,0.28)";
      ctx.lineWidth = i === 0 ? 4 : 2;
      roundRect(ctx, cx, cy, cw, ch, 20);
      ctx.stroke();
    });
  }

  // Top-items chips (Deadlock): official shop icon, name and in how many
  // recorded matches (all time) the item was bought.
  if (topItems.length > 0) {
    const covered = data.topItemsMatchesCovered ?? 0;
    const coveredLabel = covered > 0 ? ` · ALL TIME (${covered} PARTIDAS)` : " · ALL TIME";
    const label = `TOP ${topItems.length} ${topItems.length === 1 ? "ITEM" : "ITENS"}${coveredLabel}`;
    ctx.fillStyle = pal.accent2;
    ctx.font = "700 27px 'IBM Plex Mono', monospace";
    ctx.fillText(label, pad, itemsY - 14);
    const labelW = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    roundRect(ctx, pad + labelW + 20, itemsY - 23, w - pad * 2 - labelW - 20, 3, 2);
    ctx.fill();

    const slotColors: Record<string, string> = {
      spirit: "#c084fc",
      weapon: "#f0a13c",
      vitality: "#57d977",
    };
    const gap = 16;
    const cw = (w - pad * 2 - gap * (topItems.length - 1)) / topItems.length;
    const iconSize = itemsChipH - 28;
    topItems.forEach((item, i) => {
      const cx = pad + i * (cw + gap);
      const cy = itemsY;
      const slotColor = (item.slotType && slotColors[item.slotType]) || pal.accent;
      ctx.fillStyle = pal.chip;
      roundRect(ctx, cx, cy, cw, itemsChipH, 20);
      ctx.fill();
      ctx.strokeStyle = slotColor;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2;
      roundRect(ctx, cx, cy, cw, itemsChipH, 20);
      ctx.stroke();
      ctx.globalAlpha = 1;

      const img = itemImages[i] ?? null;
      ctx.save();
      roundRect(ctx, cx + 14, cy + 14, iconSize, iconSize, 14);
      ctx.clip();
      if (img) {
        drawCover(ctx, img, cx + 14, cy + 14, iconSize, iconSize);
      } else {
        ctx.fillStyle = slotColor;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(cx + 14, cy + 14, iconSize, iconSize);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#ffffff";
        ctx.font = "900 44px Archivo, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(item.name.slice(0, 1).toUpperCase(), cx + 14 + iconSize / 2, cy + 14 + iconSize / 2 + 16);
        ctx.textAlign = "left";
      }
      ctx.restore();
      // Rank badge over the icon corner: gold for #1, dark glass for the rest.
      ctx.font = "700 20px 'IBM Plex Mono', monospace";
      const rankText = `#${i + 1}`;
      const rankW = ctx.measureText(rankText).width + 18;
      ctx.fillStyle = i === 0 ? "#e8b34b" : "rgba(4,8,16,0.78)";
      roundRect(ctx, cx + 6, cy + 6, rankW, 30, 15);
      ctx.fill();
      ctx.fillStyle = i === 0 ? "#241a02" : "#ffffff";
      ctx.fillText(rankText, cx + 15, cy + 28);

      const textX = cx + 14 + iconSize + 16;
      const textW = cx + cw - 14 - textX;
      let nameSize = itemsChipH >= 112 ? 31 : itemsChipH >= 96 ? 27 : 23;
      let nameLines: string[] = [];
      while (nameSize > 20) {
        ctx.font = `900 ${nameSize}px Archivo, system-ui, sans-serif`;
        nameLines = wrapText(ctx, item.name, textW, 2);
        const widest = Math.max(...nameLines.map((l) => ctx.measureText(l).width));
        if (widest <= textW) break;
        nameSize -= 2;
      }
      let lineSize = itemsChipH >= 112 ? 24 : itemsChipH >= 96 ? 21 : 19;
      ctx.font = `600 ${lineSize}px 'IBM Plex Mono', monospace`;
      while (ctx.measureText(item.line).width > textW && lineSize > 16) {
        lineSize -= 2;
        ctx.font = `600 ${lineSize}px 'IBM Plex Mono', monospace`;
      }
      const nameLineH = nameSize * 1.08;
      const blockH = nameLineH * nameLines.length + lineSize + (itemsChipH < 96 ? 6 : 10);
      let textY = cy + (itemsChipH - blockH) / 2 + nameSize * 0.85;
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${nameSize}px Archivo, system-ui, sans-serif`;
      nameLines.forEach((line) => {
        ctx.fillText(line, textX, textY);
        textY += nameLineH;
      });
      ctx.fillStyle = slotColor;
      ctx.font = `600 ${lineSize}px 'IBM Plex Mono', monospace`;
      ctx.fillText(item.line, textX, textY - nameLineH + lineSize + (itemsChipH < 96 ? 8 : 12));
    });
  }

  // Patrons versus chip (Deadlock): Hidden King (Amber) against
  // Archmother (Sapphire), each with win rate, record and a rate bar.
  if (patrons) {
    const label = "VITÓRIAS POR PATRONO";
    ctx.fillStyle = pal.accent2;
    ctx.font = "700 27px 'IBM Plex Mono', monospace";
    ctx.fillText(label, pad, patronsY - 14);
    const labelW = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    roundRect(ctx, pad + labelW + 20, patronsY - 23, w - pad * 2 - labelW - 20, 3, 2);
    ctx.fill();

    const chipW = w - pad * 2;
    const halfW = chipW / 2;
    // Text scales down for the square chip but never past the portrait
    // size, so name and percentage never collide in the story chip.
    const s = Math.min(1, patronsChipH / 104);
    const yOff = (patronsChipH - 104 * s) / 2;
    ctx.fillStyle = pal.chip;
    roundRect(ctx, pad, patronsY, chipW, patronsChipH, 20);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 2;
    roundRect(ctx, pad, patronsY, chipW, patronsChipH, 20);
    ctx.stroke();
    // Center divider under the VS pill
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(pad + halfW - 1, patronsY + yOff + 16 * s, 2, 104 * s - 32 * s);

    const sides = [
      { ...patrons.hiddenKing, name: "HIDDEN KING", side: "ÂMBAR", color: "#f0a13c", mirror: false },
      { ...patrons.archmother, name: "ARCHMOTHER", side: "SAFIRA", color: "#57a8e8", mirror: true },
    ];
    sides.forEach((patron) => {
      const rate = patron.wins / patron.matches;
      const pct = `${(rate * 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}%`;
      const inner = 28 * s;
      const halfX = pad + (patron.mirror ? halfW : 0);
      const textX = patron.mirror ? halfX + halfW - inner : halfX + inner;
      // The percentage stops clear of the VS pill (radius 27*s) instead of
      // running right up to the center divider, and it is set in Archivo:
      // in the mono face the decimal comma takes a full character width,
      // which read as "47 , 6%" and ate the space the name needed.
      const centerGap = 48 * s;
      const pctX = patron.mirror ? halfX + centerGap : halfX + halfW - centerGap;
      let pctSize = 42 * s;
      ctx.font = `900 ${Math.round(pctSize)}px Archivo, system-ui, sans-serif`;
      while (ctx.measureText(pct).width > 150 * s && pctSize > 28 * s) {
        pctSize -= 2 * s;
        ctx.font = `900 ${Math.round(pctSize)}px Archivo, system-ui, sans-serif`;
      }
      const pctW = ctx.measureText(pct).width;
      ctx.textAlign = patron.mirror ? "right" : "left";
      // Patron dot + name, shrunk to whatever room the percentage leaves.
      const nameAvail = halfW - inner - centerGap - pctW - 28 * s - 16 * s;
      let nameSize = 27 * s;
      ctx.font = `900 ${Math.round(nameSize)}px Archivo, system-ui, sans-serif`;
      while (ctx.measureText(patron.name).width > nameAvail && nameSize > 18 * s) {
        nameSize -= 1.5 * s;
        ctx.font = `900 ${Math.round(nameSize)}px Archivo, system-ui, sans-serif`;
      }
      const nameW = ctx.measureText(patron.name).width;
      const dotX = patron.mirror ? textX - nameW - 26 * s : textX + 9 * s;
      ctx.fillStyle = patron.color;
      ctx.beginPath();
      ctx.arc(dotX, patronsY + yOff + 34 * s, 9 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(patron.name, patron.mirror ? textX : textX + 28 * s, patronsY + yOff + 44 * s);
      // Side + record, kept inside the name column so it never slides
      // under the percentage.
      const record = `${patron.side} · ${patron.wins}/${patron.matches} PARTIDAS`;
      const recordAvail = halfW - inner - centerGap - pctW - 28 * s;
      let recordSize = 19 * s;
      ctx.font = `600 ${Math.round(recordSize)}px 'IBM Plex Mono', monospace`;
      while (ctx.measureText(record).width > recordAvail && recordSize > 14 * s) {
        recordSize -= 1 * s;
        ctx.font = `600 ${Math.round(recordSize)}px 'IBM Plex Mono', monospace`;
      }
      ctx.fillStyle = "rgba(200,216,236,0.95)";
      // Shorter chips lift the record a little so the rate bar below
      // never touches its descenders.
      ctx.fillText(
        record,
        patron.mirror ? textX : textX + 28 * s,
        patronsY + yOff + (s < 0.85 ? 69 : 74) * s,
      );
      // Win rate, toward the center
      ctx.textAlign = patron.mirror ? "left" : "right";
      ctx.fillStyle = patron.color;
      ctx.font = `900 ${Math.round(pctSize)}px Archivo, system-ui, sans-serif`;
      ctx.fillText(pct, pctX, patronsY + yOff + 58 * s);
      ctx.textAlign = "left";
      // Win-rate bar along the chip bottom
      const barX = halfX + inner;
      const barW = halfW - inner * 2;
      const barY = patronsY + patronsChipH - 20 * s;
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      roundRect(ctx, barX, barY, barW, 8 * s, 4 * s);
      ctx.fill();
      ctx.fillStyle = patron.color;
      roundRect(ctx, barX, barY, Math.max(barW * rate, 8 * s), 8 * s, 4 * s);
      ctx.fill();
    });

    // VS pill over the divider
    const vsR = 27 * s;
    ctx.fillStyle = pal.bg;
    ctx.beginPath();
    ctx.arc(pad + halfW, patronsY + yOff + 46 * s, vsR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(24 * s)}px 'IBM Plex Mono', monospace`;
    ctx.textAlign = "center";
    ctx.fillText("VS", pad + halfW, patronsY + yOff + 55 * s);
    ctx.textAlign = "left";
  }

  // Recent-form strip (Deadlock): label, the win/loss sequence as V/D
  // dots (oldest first, most recent ringed at the right end) and the
  // win rate with the record. Green at or above half, red below.
  if (recentForm) {
    const chipW = w - pad * 2;
    const s = Math.min(1.12, recentStripH / 68);
    ctx.fillStyle = pal.chip;
    roundRect(ctx, pad, recentY, chipW, recentStripH, 20);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = 2;
    roundRect(ctx, pad, recentY, chipW, recentStripH, 20);
    ctx.stroke();

    const rate = recentForm.wins / recentForm.matches;
    const pct = `${(rate * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
    const losses = recentForm.matches - recentForm.wins;
    const record = `${recentForm.wins}V – ${losses}D`;
    const rateColor = rate >= 0.5 ? "#a4d007" : "#f87171";
    const midY = recentY + recentStripH / 2;

    // Label block, left
    const labelX = pad + 28 * s;
    ctx.fillStyle = pal.accent2;
    ctx.font = `700 ${Math.round(26 * s)}px 'IBM Plex Mono', monospace`;
    ctx.fillText("FORMA RECENTE", labelX, midY - 4 * s);
    ctx.fillStyle = "rgba(200,216,236,0.95)";
    ctx.font = `600 ${Math.round(19 * s)}px 'IBM Plex Mono', monospace`;
    ctx.fillText(`ÚLTIMAS ${recentForm.matches} PARTIDAS`, labelX, midY + 24 * s);

    // Win rate + record, right
    ctx.textAlign = "right";
    ctx.fillStyle = rateColor;
    ctx.font = `900 ${Math.round(42 * s)}px Archivo, system-ui, sans-serif`;
    ctx.fillText(pct, pad + chipW - 28 * s, midY + 2 * s);
    ctx.fillStyle = "rgba(200,216,236,0.95)";
    ctx.font = `600 ${Math.round(20 * s)}px 'IBM Plex Mono', monospace`;
    ctx.fillText(record, pad + chipW - 28 * s, midY + 28 * s);
    ctx.textAlign = "left";

    // Sequence dots, centered in the space the label and rate leave.
    const dots = recentForm.results.slice(-10);
    const zoneX = pad + 300 * s;
    const zoneW = chipW - 300 * s - 170 * s;
    const dotGap = 8 * s;
    const dotD = Math.min(36 * s, (zoneW - dotGap * (dots.length - 1)) / dots.length);
    const dotsW = dotD * dots.length + dotGap * (dots.length - 1);
    const dotsX = zoneX + (zoneW - dotsW) / 2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    dots.forEach((won, i) => {
      const cx = dotsX + i * (dotD + dotGap) + dotD / 2;
      ctx.fillStyle = won ? "#a4d007" : "rgba(229,72,77,0.9)";
      ctx.beginPath();
      ctx.arc(cx, midY, dotD / 2, 0, Math.PI * 2);
      ctx.fill();
      if (i === dots.length - 1) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, midY, dotD / 2 + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = won ? "#14240a" : "#ffffff";
      ctx.font = `800 ${Math.round(dotD * 0.52)}px Archivo, system-ui, sans-serif`;
      ctx.fillText(won ? "V" : "D", cx, midY + 1);
    });
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  // Genres above the title
  if (showGenres) {
    ctx.fillStyle = "rgba(232,238,246,0.85)";
    ctx.font = "600 30px 'IBM Plex Mono', monospace";
    const genreList = data.genres.slice(0, 3);
    while (
      genreList.length > 1 &&
      ctx.measureText(genreList.join(" · ").toUpperCase()).width > titleMaxWidth
    ) {
      genreList.pop();
    }
    ctx.fillText(genreList.join(" · ").toUpperCase(), pad, titleTop - 28);
  }

  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${titleSize}px Archivo, system-ui, sans-serif`;
  titleLines.forEach((line, i) => {
    ctx.fillText(line, pad, titleTop + lineHeight * (i + 1) - titleSize * 0.12);
  });
  // Accent underline under the title. In the tight layout the hero-row
  // label sits right below the title, so the underline hugs the title
  // instead of striking through the label.
  ctx.fillStyle = pal.accent2;
  roundRect(ctx, pad, titleBottom + (tight ? 0 : 14), 132, tight ? 7 : 9, 5);
  ctx.fill();

  // Profile row above genres/title (smaller when the Deadlock rows
  // squeeze the card, so it stays clear of the headline)
  const profileY = titleTop - (showGenres ? 150 : 96);
  const avatarSize = tight ? (format === "quadrado" ? 64 : 80) : 92;
  if (avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(pad + avatarSize / 2, profileY - avatarSize / 2 + 12, avatarSize / 2, 0, Math.PI * 2);
    ctx.clip();
    drawCover(ctx, avatar, pad, profileY - avatarSize + 12, avatarSize, avatarSize);
    ctx.restore();
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(pad + avatarSize / 2, profileY - avatarSize / 2 + 12, avatarSize / 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  const nameX = pad + (avatar ? avatarSize + 28 : 0);
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${avatarSize <= 64 ? 40 : avatarSize <= 80 ? 46 : 52}px Archivo, system-ui, sans-serif`;
  ctx.fillText(data.personaName, nameX, data.playing ? profileY - 18 : profileY - 14);
  if (data.playing) {
    ctx.fillStyle = pal.accent2;
    ctx.font = `600 ${avatarSize <= 64 ? 26 : 32}px 'IBM Plex Mono', monospace`;
    ctx.fillText("● jogando agora", nameX, profileY + 30);
  }

  // Stat chips
  if (stats.length > 0) {
    const gap = 20;
    const boxW = (w - pad * 2 - gap * (stats.length - 1)) / stats.length;
    stats.forEach((stat, i) => {
      const x = pad + i * (boxW + gap);
      ctx.fillStyle = pal.chip;
      roundRect(ctx, x, statsY, boxW, statBoxH, 22);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 2;
      roundRect(ctx, x, statsY, boxW, statBoxH, 22);
      ctx.stroke();
      ctx.fillStyle = i === 0 ? "#e8b34b" : pal.accent;
      roundRect(ctx, x + 26, statsY + 18, 44, 6, 3);
      ctx.fill();
      ctx.fillStyle = i === 0 ? "#e8b34b" : "#ffffff";
      const compactStats = statBoxH < 160;
      ctx.font = `700 ${compactStats ? 48 : 58}px 'IBM Plex Mono', monospace`;
      let value = stat.value;
      while (ctx.measureText(value).width > boxW - 36 && value.length > 1) {
        value = value.slice(0, -1);
      }
      ctx.fillText(value, x + 26, statsY + (compactStats ? 66 : 78));
      ctx.fillStyle = "rgba(180,198,220,0.95)";
      ctx.font = `600 ${compactStats ? 23 : 25}px 'IBM Plex Mono', monospace`;
      const labelLines = wrapText(ctx, stat.label.toUpperCase(), boxW - 40, 2);
      // Two label lines must stay inside the shorter squeezed chips.
      const labelY = compactStats ? Math.min(104, statBoxH - 36) : 122;
      labelLines.forEach((line, li) => {
        ctx.fillText(line, x + 26, statsY + labelY + li * (compactStats ? 25 : 30));
      });
    });
  }

  // Footer (left text truncates so it never collides with the right label)
  ctx.font = "600 28px 'IBM Plex Mono', monospace";
  const footerRight = data.footerRight ?? "STEAM";
  const footerMax = w - pad * 2 - ctx.measureText(footerRight).width - 36;
  let footer = data.footer;
  while (ctx.measureText(footer).width > footerMax && footer.length > 1) {
    footer = footer.slice(0, -1);
  }
  if (footer !== data.footer) footer = `${footer.trimEnd()}…`;
  ctx.fillStyle = "rgba(180,198,220,0.9)";
  ctx.fillText(footer, pad, footerY);
  ctx.textAlign = "right";
  ctx.fillStyle = pal.accent;
  ctx.fillText(footerRight, w - pad, footerY);
  ctx.textAlign = "left";
}
