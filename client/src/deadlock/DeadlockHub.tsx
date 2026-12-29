// Hub do Deadlock: Meu jogo · Heróis · Meta · Builds · Mapa · Novidades · Lore.

import { lazy, Suspense } from "react";
import { useRoute } from "../router";
import { HeroesArea } from "../DeadlockGlossary";
import { Lore } from "./Lore";
import { MetaTable } from "./MetaTable";
import { MyGame, type MyGameProps } from "./MyGame";
import { News } from "./News";
import { Message, Tabs, deadlockPath } from "./parts";

const Builds = lazy(() => import("./Builds").then((m) => ({ default: m.Builds })));
const GameMap = lazy(() => import("./GameMap").then((m) => ({ default: m.GameMap })));

export default function DeadlockHub(props: MyGameProps) {
  const [, area = "", slug] = useRoute().parts;
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Deadlock</h1>
      <div className="lg:hidden">
      <Tabs
        label="Áreas do Deadlock"
        items={[
          { to: "/deadlock", text: "Meu jogo", active: !["herois", "meta", "builds", "mapa", "novidades", "lore"].includes(area) },
          { to: deadlockPath("/deadlock/herois"), text: "Heróis", active: area === "herois" },
          { to: deadlockPath("/deadlock/meta"), text: "Meta", active: area === "meta" },
          { to: deadlockPath("/deadlock/builds"), text: "Builds", active: area === "builds" },
          { to: "/deadlock/mapa", text: "Mapa", active: area === "mapa" },
          { to: "/deadlock/novidades", text: "Novidades", active: area === "novidades" },
          { to: "/deadlock/lore", text: "Lore", active: area === "lore" },
        ]}
      />
      </div>
      {area === "herois" ? <HeroesArea slug={slug} /> : area === "meta" ? <MetaTable steamId={props.steamId} /> : area === "builds" ? <Suspense fallback={<Message>Abrindo as builds…</Message>}><Builds steamId={props.steamId} /></Suspense> : area === "mapa" ? <Suspense fallback={<Message>Abrindo o mapa…</Message>}><GameMap /></Suspense> : area === "novidades" ? <News steamId={props.steamId} /> : area === "lore" ? <Lore /> : <MyGame {...props} />}
      {area !== "lore" && area !== "mapa" && (
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          Dados de partidas: API comunitária deadlock-api.com, não oficial. Partidas que ela não registrou não aparecem aqui.
        </p>
      )}
    </div>
  );
}
