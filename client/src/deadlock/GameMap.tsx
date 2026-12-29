// Mapa: objetivos, farm e rotas sugeridas sobre a imagem do jogo.
// Tudo é um SVG só; o zoom muda o viewBox, então nada perde nitidez.

import { useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { FarmRoute, MapLayer, MapPoint, MapResponse, MapTimer } from "../../../shared/deadlock";
import { Choice, Message, Panel, count } from "./parts";
import { useMap } from "./queries";

type LayerId = MapLayer | "midBoss";

interface LayerInfo {
  id: LayerId;
  name: string;
  /** Letra dentro do marcador; vazio = ponto pequeno. */
  glyph: string;
  color: string;
  text: string;
}

const TEAM_COLOR = ["var(--amber-side)", "var(--sapphire-side)"] as const;
const TEAM_NAME = ["Hidden King · Âmbar", "Archmother · Safira"] as const;

const GROUPS: { title: string; layers: LayerInfo[] }[] = [
  {
    title: "Objetivos",
    layers: [
      { id: "guardian", name: "Guardião", glyph: "G", color: "", text: "Primeira defesa de cada rota. Derrube os três para abrir caminho até os Andadores." },
      { id: "walker", name: "Andador", glyph: "A", color: "", text: "Segunda defesa da rota, bem mais resistente. Cuidado com o pisão: ele atinge quem está perto." },
      { id: "patron", name: "Patrono", glyph: "P", color: "", text: "O objetivo final. Depois dos Guardiões da Base e dos Santuários, derrubar o Patrono inimigo vence a partida." },
      { id: "midBoss", name: "Mid-Boss", glyph: "M", color: "#ff8f7a", text: "Fica no Fosso, no subsolo do centro. Ao morrer, solta 3 cristais: quebre cada um com um golpe corpo a corpo pesado. Cada cristal deixa alguém do time reviver no lugar em que caiu. O efeito dura 3 minutos." },
      { id: "rift", name: "Fenda Instável", glyph: "F", color: "#d59bff", text: "Ponto de captura: o time que dominar a área ganha almas para todos. O jogo avisa antes de abrir. Quem está perdendo captura mais rápido." },
      { id: "urn", name: "Urna de Almas", glyph: "U", color: "#ffe27a", text: "Pegue a Urna e leve até o ponto de entrega do outro lado do mapa. Paga muitas almas, mas quem carrega fica exposto. Aqui estão os pontos em que ela pode aparecer." },
      { id: "bridge", name: "Bônus da ponte", glyph: "B", color: "#7fe0a3", text: "Bônus temporário de arma, sobrevivência, espiritualidade ou movimentação." },
    ],
  },
  {
    title: "Farm",
    layers: [
      { id: "crate", name: "Caixa", glyph: "", color: "#e8a45c", text: "Caixa de madeira. Nem toda caixa solta almas." },
      { id: "heavyCrate", name: "Caixa pesada", glyph: "", color: "#ff6b57", text: "Sempre solta almas, e o dobro da comum. Precisa de golpe corpo a corpo pesado." },
      { id: "statue", name: "Estátua dourada", glyph: "", color: "#ffe27a", text: "Metade das vezes solta um bônus permanente, como vida, munição ou dano. Os bônus melhoram aos 10 e aos 30 minutos." },
      { id: "campWeak", name: "Criaturas fracas", glyph: "1", color: "#b9dc5e", text: "Acampamento mais fácil, bom para o começo da partida." },
      { id: "campMedium", name: "Criaturas médias", glyph: "2", color: "#b9dc5e", text: "O acampamento mais comum do mapa." },
      { id: "campStrong", name: "Criaturas fortes", glyph: "3", color: "#b9dc5e", text: "Rende mais, mas demora para matar sozinho no começo." },
      { id: "vault", name: "Sacrifício", glyph: "S", color: "#6fd6e8", text: "Máquina do Sacrifício e Sacrilégio: bata nela corpo a corpo para ganhar almas." },
    ],
  },
  {
    title: "Apoio e movimento",
    layers: [
      { id: "shop", name: "Loja", glyph: "$", color: "", text: "Loja da rota, na cor do time dono." },
      { id: "secretShop", name: "Loja secreta", glyph: "$", color: "#d59bff", text: "Fica no subsolo e atende os dois times." },
      { id: "snack", name: "Lanche de cura", glyph: "", color: "#8ff0b5", text: "Recupera vida sem voltar à base." },
      { id: "teleporter", name: "Teletransporte", glyph: "T", color: "#a9b8ff", text: "Leva a outro ponto do mapa. Fica no subsolo." },
      { id: "bouncePad", name: "Trampolim", glyph: "", color: "#a9b8ff", text: "Joga você para longe." },
      { id: "rope", name: "Corda", glyph: "", color: "#f6efdf", text: "Suba por ela para chegar aos telhados." },
      { id: "vent", name: "Saída de vapor", glyph: "", color: "#9fb4b8", text: "Parado dentro do vapor, você some para os inimigos até atacar ou um deles entrar." },
      { id: "veil", name: "Véu cósmico", glyph: "", color: "#d59bff", text: "Cortina que bloqueia a visão, mas deixa passar." },
    ],
  },
];

const LAYERS = GROUPS.flatMap((g) => g.layers);
const START: LayerId[] = ["guardian", "walker", "patron", "midBoss", "rift", "urn", "bridge"];
const MID_BOSS: MapPoint[] = [{ x: 0.5, y: 0.5 }];
const SIZE = 1000;
const MAX_ZOOM = 6;

const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const timerText = (t: MapTimer): string =>
  `${t.first ? `Aparece aos ${clock(t.first)}` : "Está lá desde o começo"} e volta ${clock(t.every)} depois.`;

function colorOf(layer: LayerInfo, p: MapPoint): string {
  return layer.color || TEAM_COLOR[p.team ?? 0];
}

/** Almas de uma caixa num minuto da partida. */
function crateNote(map: MapResponse, id: LayerId): string | null {
  if (id !== "crate" && id !== "heavyCrate") return null;
  const s = map.crateSouls?.[id];
  if (!s) return null;
  const at = (min: number) => count(s.base + s.perMinute * min);
  return `${s.chance < 1 ? `Solta almas em ${Math.round(s.chance * 100)}% das vezes: ` : ""}${at(5)} almas aos 5 min, ${at(20)} aos 20.`;
}

function details(map: MapResponse, layer: LayerInfo): string {
  const timer = map.timers[layer.id];
  const bounty = layer.id === "guardian" ? map.bounties?.guardian : layer.id === "walker" ? map.bounties?.walker : null;
  return [
    layer.text,
    bounty ? `Vale ${count(bounty)} almas para o time.` : null,
    crateNote(map, layer.id),
    timer ? timerText(timer) : null,
  ].filter(Boolean).join(" ");
}

function Marker({ layer, x, y, color, r }: { layer: LayerInfo; x: number; y: number; color: string; r: number }) {
  if (!layer.glyph) return <circle cx={x} cy={y} r={r * 0.42} fill={color} stroke="#08191d" strokeWidth={r * 0.12} />;
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={color} stroke="#08191d" strokeWidth={r * 0.18} />
      <text x={x} y={y} dy="0.36em" textAnchor="middle" fontSize={r * 1.35} fontWeight={800} fill="#08191d">{layer.glyph}</text>
    </g>
  );
}

const stopText = (stop: FarmRoute["stops"][number]): string =>
  [
    stop.heavy ? `${stop.heavy} ${stop.heavy > 1 ? "caixas pesadas" : "caixa pesada"}` : null,
    stop.crates ? `${stop.crates} ${stop.crates > 1 ? "caixas" : "caixa"}` : null,
    stop.camp ? LAYERS.find((l) => l.id === stop.camp)?.name.toLowerCase() : null,
  ].filter(Boolean).join(" e ");

export function GameMap() {
  const query = useMap();
  if (query.isPending) return <Message>Abrindo o mapa…</Message>;
  if (!query.data?.available) return <Message>{query.data?.error ?? "Não consegui abrir o mapa agora."}</Message>;
  return <MapView map={query.data} />;
}

function MapView({ map }: { map: MapResponse }) {
  const [shown, setShown] = useState<ReadonlySet<LayerId>>(() => new Set(START));
  const [lanes, setLanes] = useState(true);
  const [floor, setFloor] = useState<"rua" | "tuneis" | "ratos">("rua");
  const [team, setTeam] = useState<"0" | "1">("0");
  const [lane, setLane] = useState("");
  const [kind, setKind] = useState<FarmRoute["kind"]>("crates");
  const [selected, setSelected] = useState<{ layer: LayerInfo; point: MapPoint } | null>(null);

  const route = map.routes.find((r) => r.lane === lane && r.team === Number(team) && r.kind === kind) ?? null;
  const pointsOf = (id: LayerId): MapPoint[] => (id === "midBoss" ? MID_BOSS : map.points[id] ?? []);
  const toggle = (id: LayerId) => {
    setShown((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setSelected(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="title text-[var(--text)]">Mapa</h2>
        <p className="mt-2 max-w-[65ch] text-[var(--dim)]">
          Toque num ponto para saber o que é. Escolha uma rota de farm para ver o caminho parada por parada.
        </p>
      </div>

      {/* O mapa é quadrado: a largura dele para na altura da tela e os painéis ficam com o resto.
          Celular: tudo em fila. PC: mapa e camadas. Monitor largo: mapa, guia e camadas. */}
      <div className="grid items-start gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,calc(100dvh-6rem))_minmax(19rem,1fr)] min-[106rem]:grid-cols-[minmax(0,calc(100dvh-6rem))_minmax(22rem,1fr)_minmax(19rem,1fr)]">
        <div className="min-w-0 space-y-3 min-[106rem]:row-span-2">
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:flex sm:flex-wrap sm:gap-x-4 max-sm:[&_label]:flex-col max-sm:[&_label]:items-start max-sm:[&_label]:gap-1 max-sm:[&_select]:w-full">
            <Choice label="Rota de farm" value={lane} onChange={setLane}
              options={[["", "Nenhuma"], ...map.lanes.map((l) => [l.name, l.name] as const)]} />
            {lane && <Choice label="Seu lado" value={team} onChange={setTeam} options={[["0", TEAM_NAME[0]], ["1", TEAM_NAME[1]]]} />}
            {lane && <Choice label="Tipo" value={kind} onChange={setKind} options={[["crates", "Só caixas"], ["full", "Caixas e criaturas"]]} />}
            <Choice label="Andar" value={floor} onChange={setFloor}
              options={[["rua", "Rua"], ["tuneis", "Túneis do centro"], ["ratos", "Túneis dos ratos"]]} />
          </div>
          <Canvas key={route ? `${route.team}${route.lane}${route.kind}` : "todo"} map={map} floor={floor} lanes={lanes} shown={shown} pointsOf={pointsOf} route={route} selected={selected} onSelect={setSelected} />
        </div>

        <div className="min-w-0 space-y-3">
          <div aria-live="polite" className="min-h-16 rounded-xl bg-[var(--surface-2)] px-4 py-3 text-sm text-[var(--dim)]">
            {selected ? (
              <>
                <p className="font-extrabold text-[var(--text)]">
                  {selected.layer.name}
                  {selected.point.team !== undefined && ` · ${TEAM_NAME[selected.point.team]}`}
                </p>
                <p className="mt-1">{details(map, selected.layer)}</p>
              </>
            ) : <p>Toque num ponto do mapa para ver a explicação aqui.</p>}
          </div>
          {route && <RouteSteps route={route} map={map} />}
        </div>

        <div className="mt-3 space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 min-[106rem]:col-start-3">
          <div className="flex gap-2">
            <button type="button" onClick={() => setShown(new Set(LAYERS.map((l) => l.id)))} className="rounded-xl bg-[var(--surface-2)] px-4 text-sm font-bold text-[var(--text)]">Mostrar tudo</button>
            <button type="button" onClick={() => { setShown(new Set()); setSelected(null); }} className="rounded-xl bg-[var(--surface-2)] px-4 text-sm font-bold text-[var(--text)]">Limpar</button>
          </div>
          {GROUPS.map((group) => (
            <fieldset key={group.title}>
              <legend className="mb-2 text-sm font-extrabold text-[var(--text)]">{group.title}</legend>
              <div className="flex flex-wrap gap-2">
                {group.title === "Objetivos" && (
                  <LayerButton on={lanes} onClick={() => setLanes(!lanes)}
                    icon={<path d="M3 17C8 17 9 5 17 4" fill="none" stroke="#f1cc30" strokeWidth={3} strokeLinecap="round" />}>Tirolesas</LayerButton>
                )}
                {group.layers.map((layer) => (
                  <LayerButton key={layer.id} on={shown.has(layer.id)} onClick={() => toggle(layer.id)}
                    icon={<Marker layer={layer} x={10} y={10} r={9} color={layer.color || "var(--text)"} />}>
                    {layer.name} <span className="font-semibold text-[var(--dim)]">{pointsOf(layer.id).length}</span>
                  </LayerButton>
                ))}
              </div>
            </fieldset>
          ))}
        </div>

        <Guide map={map} />
      </div>

      <Glossary map={map} />
      <p className="text-xs leading-relaxed text-[var(--dim)]">
        Posições, tempos e almas saem dos arquivos do jogo, pela API comunitária deadlock-api.com. O jogo muda com
        frequência: se algo não bater na partida, vale o que está nela. A posição do Mid-Boss é aproximada, porque a API não a informa.
      </p>
    </div>
  );
}

function LayerButton({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-bold ${on ? "lit" : "bg-[var(--surface)] text-[var(--dim)] hover:bg-[var(--surface-2)]"}`}>
      <svg viewBox="0 0 20 20" className="h-5 w-5 shrink-0" aria-hidden="true">{icon}</svg>
      <span>{children}</span>
    </button>
  );
}

interface View { x: number; y: number; zoom: number }
const FULL: View = { x: 0, y: 0, zoom: 1 };

/** Mantém a janela dentro do mapa. */
function clampView(v: View): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
  const room = SIZE - SIZE / zoom;
  return { zoom, x: Math.min(room, Math.max(0, v.x)), y: Math.min(room, Math.max(0, v.y)) };
}

/** Abre já aproximado na rota escolhida. */
function fitRoute(route: FarmRoute | null): View {
  if (!route?.stops.length) return FULL;
  const all = [route.start, ...route.stops];
  const xs = all.map((p) => p.x * SIZE);
  const ys = all.map((p) => p.y * SIZE);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(right - left, bottom - top) + 80;
  return clampView({ zoom: SIZE / span, x: (left + right - span) / 2, y: (top + bottom - span) / 2 });
}

function Canvas({ map, floor, lanes, shown, pointsOf, route, selected, onSelect }: {
  map: MapResponse;
  floor: "rua" | "tuneis" | "ratos";
  lanes: boolean;
  shown: ReadonlySet<LayerId>;
  pointsOf: (id: LayerId) => MapPoint[];
  route: FarmRoute | null;
  selected: { layer: LayerInfo; point: MapPoint } | null;
  onSelect: (s: { layer: LayerInfo; point: MapPoint } | null) => void;
}) {
  const [view, setView] = useState<View>(() => fitRoute(route));
  const svg = useRef<SVGSVGElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const span = SIZE / view.zoom;
  // Marcadores crescem menos que o mapa: aproximar separa os pontos.
  const r = 15 / Math.pow(view.zoom, 0.7);

  /** Muda o zoom mantendo parado o ponto (fx, fy), de 0 a 1 na tela. */
  const zoomBy = (factor: number, fx = 0.5, fy = 0.5) =>
    setView((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * factor));
      const keep = SIZE / v.zoom - SIZE / zoom;
      return clampView({ zoom, x: v.x + keep * fx, y: v.y + keep * fy });
    });

  function onMove(e: PointerEvent) {
    const last = fingers.current.get(e.pointerId);
    const box = svg.current?.getBoundingClientRect();
    if (!last || !box) return;
    const now = { x: e.clientX, y: e.clientY };
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (!other && !moved.current && Math.hypot(now.x - last.x, now.y - last.y) < 6) return;
    moved.current = true;
    if (other) {
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      if (before > 0) {
        zoomBy(after / before, ((now.x + other.x) / 2 - box.left) / box.width, ((now.y + other.y) / 2 - box.top) / box.height);
      }
    } else {
      const dx = ((now.x - last.x) / box.width) * SIZE;
      const dy = ((now.y - last.y) / box.height) * SIZE;
      setView((v) => clampView({ ...v, x: v.x - dx / v.zoom, y: v.y - dy / v.zoom }));
    }
    fingers.current.set(e.pointerId, now);
  }

  function pick(clientX: number, clientY: number) {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const x = view.x + ((clientX - box.left) / box.width) * span;
    const y = view.y + ((clientY - box.top) / box.height) * span;
    // Alvo de 24 px, seja qual for o zoom.
    let best = (24 / box.width) * span;
    let hit: { layer: LayerInfo; point: MapPoint } | null = null;
    for (const layer of LAYERS) {
      if (!shown.has(layer.id)) continue;
      for (const point of pointsOf(layer.id)) {
        const d = Math.hypot(point.x * SIZE - x, point.y * SIZE - y);
        if (d < best) [best, hit] = [d, { layer, point }];
      }
    }
    onSelect(hit);
  }

  const tunnels = floor === "tuneis" ? map.images.midTunnels : floor === "ratos" ? map.images.ratTunnels : null;
  const markers = useMemo(
    () =>
      // Pontos pequenos por baixo, marcadores com letra por cima.
      [...LAYERS].filter((l) => shown.has(l.id)).sort((a, b) => a.glyph.length - b.glyph.length).map((layer) => (
        <g key={layer.id}>
          {pointsOf(layer.id).map((p, i) => (
            <Marker key={i} layer={layer} x={p.x * SIZE} y={p.y * SIZE} r={r} color={colorOf(layer, p)} />
          ))}
        </g>
      )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shown, r, map],
  );
  const path = route ? [route.start, ...route.stops, route.start].map((p) => `${p.x * SIZE},${p.y * SIZE}`).join(" ") : "";
  const control = "flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface)] text-xl font-bold text-[var(--text)] disabled:opacity-40";

  return (
    <div className="relative overflow-hidden rounded-xl bg-[#35565a]">
      <svg
        ref={svg}
        viewBox={`${view.x} ${view.y} ${span} ${span}`}
        role="img"
        aria-label="Mapa do Deadlock com os pontos escolhidos. As explicações estão em texto abaixo."
        className={`block aspect-square w-full select-none ${view.zoom > 1 ? "cursor-grab" : ""}`}
        // Sem zoom, arrastar o dedo rola a página; com zoom, move o mapa.
        style={{ touchAction: view.zoom > 1 ? "none" : "pan-y" }}
        onPointerDown={(e) => {
          if (fingers.current.size === 0) moved.current = false;
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={onMove}
        onPointerUp={(e) => {
          if (fingers.current.delete(e.pointerId) && !moved.current) pick(e.clientX, e.clientY);
        }}
        onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
      >
        <image href={map.images.base} width={SIZE} height={SIZE} opacity={tunnels ? 0.45 : 1} style={{ filter: "brightness(1.5)" }} />
        {tunnels && <image href={tunnels} width={SIZE} height={SIZE} style={{ filter: "brightness(3.5)" }} />}
        {lanes && map.lanes.map((l) => (
          <polyline key={l.name} points={l.points.map(([x, y]) => `${x * SIZE},${y * SIZE}`).join(" ")}
            fill="none" stroke={l.color} strokeWidth={r * 0.3} strokeLinejoin="round" opacity={route ? 0.35 : 0.85} />
        ))}
        <g opacity={route ? 0.55 : 1}>{markers}</g>
        {route && (
          <g>
            <polyline points={path} fill="none" stroke="#08191d" strokeWidth={r * 0.62} strokeLinejoin="round" />
            <polyline points={path} fill="none" stroke="var(--text)" strokeWidth={r * 0.32} strokeLinejoin="round" strokeDasharray={`${r * 0.9} ${r * 0.5}`} />
            {route.stops.map((s, i) => (
              <g key={i}>
                <circle cx={s.x * SIZE} cy={s.y * SIZE} r={r * 0.95} fill={s.camp ? "#b9dc5e" : "var(--text)"} stroke="#08191d" strokeWidth={r * 0.18} />
                <text x={s.x * SIZE} y={s.y * SIZE} dy="0.36em" textAnchor="middle" fontSize={r * 1.15} fontWeight={800} fill="#08191d">{i + 1}</text>
              </g>
            ))}
            <circle cx={route.start.x * SIZE} cy={route.start.y * SIZE} r={r * 1.15} fill={TEAM_COLOR[route.team]} stroke="var(--text)" strokeWidth={r * 0.25} />
            <text x={route.start.x * SIZE} y={route.start.y * SIZE} dy="0.36em" textAnchor="middle" fontSize={r * 1.35} fontWeight={800} fill="#08191d">G</text>
          </g>
        )}
        {selected && (
          <circle cx={selected.point.x * SIZE} cy={selected.point.y * SIZE} r={r * 1.5} fill="none" stroke="var(--accent)" strokeWidth={r * 0.28} />
        )}
      </svg>
      <div className="absolute bottom-2 right-2 flex gap-1.5">
        {view.zoom > 1 && <button type="button" onClick={() => setView(FULL)} className={"flex h-11 items-center rounded-xl bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)]"}>Ver inteiro</button>}
        <button type="button" aria-label="Afastar" disabled={view.zoom <= 1} onClick={() => zoomBy(1 / 1.6)} className={control}>−</button>
        <button type="button" aria-label="Aproximar" disabled={view.zoom >= MAX_ZOOM} onClick={() => zoomBy(1.6)} className={control}>+</button>
      </div>
    </div>
  );
}

function RouteSteps({ route, map }: { route: FarmRoute; map: MapResponse }) {
  const crates = route.stops.reduce((sum, s) => sum + s.crates, 0);
  const heavy = route.stops.reduce((sum, s) => sum + s.heavy, 0);
  const souls = map.crateSouls;
  const at = (minute: number): number => {
    if (!souls) return 0;
    const one = (s: { base: number; perMinute: number; chance: number }) => (s.base + s.perMinute * minute) * s.chance;
    return crates * one(souls.crate) + heavy * one(souls.heavyCrate);
  };
  const ready = route.kind === "full" ? map.timers.campStrong?.first : map.timers.crate?.first;
  return (
    <section className="space-y-2">
      <h3 className="subheading text-[var(--text)]">Rota {route.lane}, {TEAM_NAME[route.team]}</h3>
      <p className="text-sm text-[var(--dim)]">
        Sai do seu Guardião e volta para ele: cerca de {count(route.meters)} m em linha reta, com {crates} caixas e {heavy} pesadas.
        {souls && ` As caixas rendem em média ${count(at(5))} almas aos 5 min e ${count(at(15))} aos 15.`}
        {route.kind === "full" && " As criaturas rendem à parte."}
        {ready ? ` Vale a partir dos ${clock(ready)}.` : ""}
      </p>
      <ol className="columns-1 gap-6 text-sm text-[var(--text)] sm:columns-2">
        {route.stops.map((stop, i) => (
          <li key={i} className="flex break-inside-avoid gap-3 border-b border-[var(--border)] py-1.5">
            <span className="w-6 shrink-0 text-right font-extrabold text-[var(--accent)]">{i + 1}</span>
            {stopText(stop)}
          </li>
        ))}
      </ol>
      <p className="text-xs leading-relaxed text-[var(--dim)]">
        Rota sugerida pelo Monitor Steam, não oficial: escolhe as paradas que dão mais almas por metro. Ela não conhece
        paredes nem escadas, então adapte o caminho. Limpe a onda da sua rota antes de sair.
      </p>
    </section>
  );
}

function Guide({ map }: { map: MapResponse }) {
  const timed = LAYERS.filter((l) => map.timers[l.id]);
  return (
    <div className="mt-3 grid items-start gap-x-8 gap-y-6 lg:col-span-full lg:grid-cols-2 min-[106rem]:col-span-1 min-[106rem]:col-start-2 min-[106rem]:grid-cols-1">
      <Panel title="Como a partida anda">
        <ol className="max-w-[65ch] list-decimal space-y-2 pl-5 text-base leading-relaxed text-[var(--text)]">
          <li>As tropas descem pelas três rotas: York, Broadway e Greenwich. Elas são a sua principal fonte de almas no começo.</li>
          <li>Entre uma onda e outra, quebre as caixas e estátuas perto da sua rota.</li>
          <li>Derrube o Guardião e depois o Andador inimigo para abrir a rota.</li>
          <li>Dispute a Urna, a Fenda e o bônus da ponte quando aparecerem. O Mid-Boss compensa depois de ganhar uma luta.</li>
          <li>Na base, caem os Guardiões da Base, os Santuários e, por último, o Patrono.</li>
        </ol>
      </Panel>
      <Panel title="Quando cada coisa aparece" note="Minuto da partida e tempo até voltar. Para as caixas, a nota de 29/11/2026 fala em 2:45, mas os arquivos do jogo ainda trazem 3:00.">
        <table className="w-full text-left text-sm text-[var(--text)]">
          <thead className="text-xs text-[var(--dim)]">
            <tr><th scope="col" className="py-1.5 font-semibold">O quê</th><th scope="col" className="font-semibold">Aparece</th><th scope="col" className="font-semibold">Volta em</th></tr>
          </thead>
          <tbody>
            {timed.map((l) => {
              const t = map.timers[l.id]!;
              return (
                <tr key={l.id} className="border-t border-[var(--border)]">
                  <th scope="row" className="py-2 font-bold">{l.name}</th>
                  <td>{t.first ? clock(t.first) : "Início"}</td>
                  <td>{clock(t.every)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function Glossary({ map }: { map: MapResponse }) {
  return (
    <Panel title="O que é cada ponto">
      <dl className="grid gap-x-8 sm:grid-cols-2 min-[106rem]:grid-cols-3">
        {LAYERS.map((l) => (
          <div key={l.id} className="flex gap-3 border-t border-[var(--border)] py-3">
            <svg viewBox="0 0 20 20" className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true">
              <Marker layer={l} x={10} y={10} r={9} color={l.color || "var(--text)"} />
            </svg>
            <div>
              <dt className="text-sm font-extrabold text-[var(--text)]">{l.name}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-[var(--dim)]">
                {l.text} {crateNote(map, l.id)}
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
