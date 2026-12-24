// Retrospectiva em PNG (1080×1350). Independente do motor dos outros cards.

export interface SeasonCard {
  name: string;
  season: string;
  range: string;
  stats: [value: string, label: string][];
  heroes: { name: string; iconUrl: string | null; line: string }[];
}

function loadImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function renderSeasonCard(card: SeasonCard): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");
  await Promise.all([document.fonts.load("900 80px Archivo"), document.fonts.load("600 30px Archivo")]).catch(() => undefined);
  const icons = await Promise.all(card.heroes.map((h) => loadImage(h.iconUrl)));

  const text = (value: string, x: number, y: number, size: number, weight: number, color: string, max = 920) => {
    ctx.fontStretch = weight >= 800 ? "expanded" : "normal";
    ctx.font = `${weight} ${size}px Archivo, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  };
  const box = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = "#24433e";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();
  };
  ctx.fillStyle = "#132825";
  ctx.fillRect(0, 0, 1080, 1350);
  text(`Deadlock, ${card.season}`, 80, 120, 30, 700, "#f4ab3f");
  text(card.name, 80, 215, 84, 900, "#f4ebd8");
  text(card.range, 80, 268, 32, 600, "#adc0b6");
  card.stats.forEach(([value, label], i) => {
    const x = 80 + (i % 2) * 470;
    const y = 320 + Math.floor(i / 2) * 170;
    box(x, y, 450, 150);
    text(value, x + 32, y + 78, 56, 900, "#f4ebd8", 386);
    text(label, x + 32, y + 120, 28, 600, "#adc0b6", 386);
  });
  text("Heróis mais jogados", 80, 890, 34, 800, "#f4ebd8");
  card.heroes.forEach((hero, i) => {
    const y = 920 + i * 120;
    box(80, y, 920, 104);
    const icon = icons[i];
    if (icon) ctx.drawImage(icon, 100, y + 14, 76, 76);
    text(hero.name, 200, y + 48, 34, 800, "#f4ebd8", 780);
    text(hero.line, 200, y + 84, 26, 600, "#adc0b6", 780);
  });
  text("Monitor Steam · partidas registradas pela deadlock-api.com", 80, 1316, 24, 600, "#adc0b6");
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG vazio"))), "image/png"),
  );
}
