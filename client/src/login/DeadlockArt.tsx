// A abertura do menu do Deadlock: a câmera desce até a rua e emenda num loop.
// Os vídeos são da Valve (panorama/videos/main_menu, menu_streets_intro e
// menu_streets_loop2) e têm só imagem, sem som.
//
// Com "movimento reduzido" ou economia de dados ligados, nada é baixado além
// de uma foto do fim da abertura, e o botão deixa a pessoa animar mesmo assim.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import introUrl from "./media/intro.webm";
import loopUrl from "./media/loop.webm";
import restUrl from "./media/rest.jpg";

const PAUSED_KEY = "monitor-steam:art-paused";
const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReduced(listener: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function prefersStill(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return window.matchMedia(REDUCED).matches || connection?.saveData === true;
}

/** null = a pessoa nunca escolheu; vale a preferência do sistema. */
function readChoice(): boolean | null {
  try {
    const saved = localStorage.getItem(PAUSED_KEY);
    return saved === null ? null : saved === "1";
  } catch {
    return null;
  }
}

/** A abertura toca uma vez por visita, não a cada troca de tela. */
let introPlayed = false;

export function DeadlockArt() {
  const still = useSyncExternalStore(subscribeReduced, prefersStill);
  const [choice, setChoice] = useState(readChoice);
  const [phase, setPhase] = useState<"still" | "intro" | "loop">("still");
  const [failed, setFailed] = useState(false);
  const [loadLoop, setLoadLoop] = useState(false);
  const introRef = useRef<HTMLVideoElement>(null);
  const loopRef = useRef<HTMLVideoElement>(null);
  const paused = choice ?? still;

  if (!paused && !failed && phase === "still") setPhase(introPlayed ? "loop" : "intro");

  useEffect(() => {
    const video = phase === "intro" ? introRef.current : loopRef.current;
    if (!video) return;
    if (paused) {
      video.pause();
      return;
    }
    video.play().catch((e: unknown) => {
      // O navegador barrou o início automático (bateria fraca no iPhone, por
      // exemplo): fica parada, com o botão para começar.
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        setChoice(true);
        setPhase("still");
      }
    });
  }, [paused, phase]);

  function togglePaused() {
    const next = !paused;
    setChoice(next);
    try {
      localStorage.setItem(PAUSED_KEY, next ? "1" : "0");
    } catch {
      // Sem armazenamento, a escolha vale só para esta visita.
    }
  }

  function fail() {
    setFailed(true);
    setPhase("still");
  }

  return (
    <div className="auth-art">
      {/* A foto é o primeiro quadro do loop: segura a cena enquanto ele carrega. */}
      {phase === "intro" ? null : <img src={restUrl} alt="" width={1920} height={1080} />}
      {phase === "still" ? null : (
        <video
          ref={loopRef}
          src={loopUrl}
          style={{ visibility: phase === "intro" ? "hidden" : undefined }}
          loop
          muted
          playsInline
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          preload={loadLoop || phase === "loop" ? "auto" : "none"}
          onPlaying={() => setPhase("loop")}
          onError={fail}
        />
      )}
      {phase === "intro" ? (
        <video
          ref={introRef}
          src={introUrl}
          muted
          playsInline
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          preload="auto"
          onPlaying={() => {
            introPlayed = true;
          }}
          onCanPlayThrough={() => setLoadLoop(true)}
          // O último quadro fica na tela até o loop começar de fato.
          onEnded={() => void loopRef.current?.play().catch(() => undefined)}
          onError={fail}
        />
      ) : null}
      {failed ? null : (
        <button type="button" className="auth-pause" onClick={togglePaused}>
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d={paused ? "M4 2.5v11l9-5.5z" : "M4 3h3v10H4zM9 3h3v10H9z"} />
          </svg>
          <span>{paused ? "Animar cena" : "Pausar cena"}</span>
        </button>
      )}
    </div>
  );
}
