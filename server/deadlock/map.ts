// Mapa do Deadlock: posições, tempos e rotas de farm, dos arquivos do jogo.

import { deadlockGet, numField, rowsOf } from "./client.js";
import { planRoute, type CampKind, type Vec } from "./farm.js";
import type { FarmRoute, MapLayer, MapPoint, MapResponse, MapTeam, MapTimer } from "../../shared/deadlock.js";

type Row = Record<string, unknown>;

const round = (n: number): number => Math.round(n * 10000) / 10000;
const obj = (v: unknown): Row => (typeof v === "object" && v !== null ? (v as Row) : {});

const CAMP: Record<string, CampKind> = { weak: "campWeak", medium: "campMedium", strong: "campStrong", vault: "vault" };

/** Camadas que vêm prontas em `entities`. */
const ENTITY: Partial<Record<MapLayer, string>> = {
  rift: "unstable_rifts",
  urn: "soul_urn_spawns",
  bridge: "bridge_buffs",
  crate: "crates",
  heavyCrate: "tough_crates",
  statue: "golden_statues",
  snack: "healing_snacks",
  teleporter: "teleporters",
  rope: "climb_ropes",
  bouncePad: "bounce_pads",
  vent: "steam_vents",
  veil: "cosmic_veils",
};

/** Entidade do jogo e campos com a primeira aparição e o intervalo. */
const TIMER: [keyof MapResponse["timers"], string, string, string][] = [
  ["crate", "citadel_breakable_prop_wooden_crate", "initial_spawn_time", "respawn_time"],
  ["heavyCrate", "citadel_breakable_prop_tough_crate", "initial_spawn_time", "respawn_time"],
  ["statue", "citadel_breakable_item_container", "initial_spawn_time", "respawn_time"],
  ["snack", "citadel_pickup_floating_health", "spawn_delay", "respawn_time"],
  ["bridge", "citadel_item_powerup_spawner", "initial_spawn_time", "spawn_interval"],
  ["campWeak", "neutral_camp_weak", "initial_spawn_delay_in_seconds", "spawn_interval_in_seconds"],
  ["campMedium", "neutral_camp_medium", "initial_spawn_delay_in_seconds", "spawn_interval_in_seconds"],
  ["campStrong", "neutral_camp_strong", "initial_spawn_delay_in_seconds", "spawn_interval_in_seconds"],
  ["vault", "neutral_camp_vaults", "initial_spawn_delay_in_seconds", "spawn_interval_in_seconds"],
  ["midBoss", "neutral_camp_midboss", "initial_spawn_delay_in_seconds", "spawn_interval_in_seconds"],
];

const LANES: Record<string, string> = { "1": "York", "3": "Broadway", "4": "Greenwich" };
const LANE_BY_COLOR: Record<string, string> = { "#f1cc30": "York", "#29b1cc": "Broadway", "#59b247": "Greenwich" };

export function buildMap(rawMap: unknown, rawEntities: unknown, rawGeneric: unknown): MapResponse {
  const map = obj(rawMap);
  const radius = numField(map.radius);
  const images = obj(map.images) as Record<string, string | undefined>;
  const base = images.plain ?? images.minimap;
  if (!radius || !base) throw new Error("A API comunitária não devolveu o mapa agora.");

  const toPoint = (p: Vec) => ({ x: round(0.5 + p[0] / (2 * radius)), y: round(0.5 - p[1] / (2 * radius)) });
  const vec = (r: Row): Vec => {
    const p = Array.isArray(r.position) ? r.position : [];
    return [numField(p[0]), numField(p[1]), numField(p[2])];
  };
  const teamOf = (v: unknown): { team?: MapTeam } => (v === 0 || v === 1 ? { team: v } : {});
  const entities = obj(map.entities);
  const rows = (name: string): Row[] => rowsOf(entities[name]);

  const points = {
    patron: [], walker: [], guardian: [], campWeak: [], campMedium: [], campStrong: [], vault: [], shop: [], secretShop: [],
  } as unknown as MapResponse["points"];
  for (const [layer, name] of Object.entries(ENTITY) as [MapLayer, string][]) {
    points[layer] = rows(name).map((r) => toPoint(vec(r)));
  }
  for (const r of rows("shops")) {
    if (r.kind === "lane") points.shop.push({ ...toPoint(vec(r)), ...teamOf(r.team) });
    if (r.kind === "secret") points.secretShop.push(toPoint(vec(r)));
  }
  const camps = rowsOf(map.neutral_camps).flatMap((r) => {
    const kind = CAMP[String(r.kind)];
    return kind ? [{ pos: vec(r), kind }] : [];
  });
  for (const c of camps) points[c.kind].push(toPoint(c.pos));

  // Os objetivos vêm como canto de um ícone com 10% do mapa: o centro é +5%.
  const guardians: { team: MapTeam; lane: string; at: MapPoint }[] = [];
  for (const [name, value] of Object.entries(obj(map.objective_positions))) {
    const m = /^team([01])_(titan|tier1|tier2)(?:_(\d))?$/.exec(name);
    if (!m) continue;
    const team = Number(m[1]) as MapTeam;
    const pos = obj(value);
    const at: MapPoint = { x: round(numField(pos.left_relative) + 0.05), y: round(numField(pos.top_relative) + 0.05), team };
    points[m[2] === "titan" ? "patron" : m[2] === "tier1" ? "guardian" : "walker"].push(at);
    const lane = LANES[m[3] ?? ""];
    if (m[2] === "tier1" && lane) guardians.push({ team, lane, at });
  }

  const lanes = rowsOf(map.zipline_paths).map((z) => {
    const [ox = 0, oy = 0] = Array.isArray(z.origin) ? z.origin.map(numField) : [];
    const color = String(z.color ?? "#ffffff").toLowerCase();
    return {
      name: LANE_BY_COLOR[color] ?? "Rota",
      color,
      points: (Array.isArray(z.P0_points) ? z.P0_points : []).flatMap((p): [number, number][] => {
        if (!Array.isArray(p)) return [];
        const at = toPoint([ox + numField(p[0]), oy + numField(p[1]), 0]);
        return [[at.x, at.y]];
      }),
    };
  });

  const byClass = new Map(rowsOf(rawEntities).map((r) => [r.class_name, r]));
  const timers: MapResponse["timers"] = {};
  for (const [layer, name, first, every] of TIMER) {
    const r = byClass.get(name);
    const timer: MapTimer = { first: numField(r?.[first]), every: numField(r?.[every]) };
    if (timer.every > 0) timers[layer] = timer;
  }
  const crateSouls = (pickup: string, prop: string) => {
    const souls = byClass.get(pickup);
    return {
      base: numField(souls?.gold_amount),
      perMinute: numField(souls?.gold_per_minute_amount),
      chance: numField(byClass.get(prop)?.powerup_drop_chance) / 100,
    };
  };
  const small = crateSouls("small_gold_pickup", "citadel_breakable_prop_wooden_crate");
  const big = crateSouls("big_gold_pickup", "citadel_breakable_prop_tough_crate");
  const reward = obj(obj(rawGeneric).objective_params);
  const bounties = { guardian: numField(reward.tier1_gold_kill), walker: numField(reward.tier2_gold_kill) };

  const crates = rows("crates").map(vec);
  const heavy = rows("tough_crates").map(vec);
  const routes = guardians.flatMap(({ team, lane, at }) =>
    (["crates", "full"] as const).map((kind): FarmRoute => {
      const xy: [number, number] = [(at.x - 0.5) * 2 * radius, (0.5 - at.y) * 2 * radius];
      // A API não dá a altura do Guardião; ele fica no nível da rua, como as caixas em volta.
      const near = [...crates].sort(
        (a, b) => Math.hypot(a[0] - xy[0], a[1] - xy[1]) - Math.hypot(b[0] - xy[0], b[1] - xy[1]),
      )[0];
      return planRoute({ team, lane, kind, start: [...xy, near?.[2] ?? 0], crates, heavy, camps, toPoint });
    }),
  );

  return {
    available: true,
    error: null,
    images: { base, midTunnels: images.mid_tunnels ?? null, ratTunnels: images.rat_tunnels ?? null },
    lanes,
    points,
    timers,
    crateSouls: small.base && big.base ? { crate: small, heavyCrate: big } : null,
    bounties: bounties.guardian && bounties.walker ? bounties : null,
    routes,
  };
}

export async function handleMap(): Promise<MapResponse> {
  try {
    const [map, entities, generic] = await Promise.all([
      deadlockGet("/v1/assets/map"),
      // Sem eles o mapa abre igual, só sem os tempos e as almas.
      deadlockGet("/v1/assets/misc-entities").catch(() => []),
      deadlockGet("/v1/assets/generic-data").catch(() => ({})),
    ]);
    return buildMap(map, entities, generic);
  } catch (e) {
    return {
      available: false,
      error: e instanceof Error ? e.message : "Não consegui buscar o mapa agora.",
      images: { base: "", midTunnels: null, ratTunnels: null },
      lanes: [],
      points: {} as MapResponse["points"],
      timers: {},
      crateSouls: null,
      bounties: null,
      routes: [],
    };
  }
}
