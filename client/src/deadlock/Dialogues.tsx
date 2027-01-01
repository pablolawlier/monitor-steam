// Aba Diálogos da Lore: conversas reais do jogo, com a voz original.

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, setParams, useRoute } from "../router";
import { HEADLINES, PROMISES, THEMES, voiceUrl, type Line, type Scene } from "./dialogues";
import { Panel, Portrait, heroPath } from "./parts";
import { useHeroRoster } from "./queries";

/** Toca uma fila de falas, uma de cada vez; só uma fila por tela. */
function useVoices() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [now, setNow] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    setNow(null);
  };
  const play = (queue: string[]) => {
    stop();
    setFailed(false);
    const el = new Audio();
    audio.current = el;
    let i = 0;
    // `audio.current` muda ao parar ou trocar de fila: avisos antigos são ignorados.
    const fail = () => {
      if (audio.current !== el) return;
      stop();
      setFailed(true);
    };
    const next = () => {
      if (audio.current !== el) return;
      const file = queue[i++];
      if (!file) return stop();
      setNow(file);
      el.src = voiceUrl(file);
      el.play().catch(fail);
    };
    el.onended = next;
    el.onerror = fail;
    next();
  };
  useEffect(() => () => {
    audio.current?.pause();
    audio.current = null;
  }, []);
  return { now, failed, play, stop };
}
type Voices = ReturnType<typeof useVoices>;

function PlayButton({ voices, queue, label }: { voices: Voices; queue: string[]; label: string }) {
  const playing = voices.now !== null && queue.includes(voices.now);
  return (
    <button
      type="button"
      onClick={() => (playing ? voices.stop() : voices.play(queue))}
      aria-label={`${playing ? "Parar" : "Ouvir"}: ${label}`}
      className="min-h-11 shrink-0 text-sm font-bold text-[var(--accent)] hover:underline"
    >
      {playing ? "■ Parar" : "▶ Ouvir"}
    </button>
  );
}

function Original({ show, text }: { show: boolean; text: string }) {
  return show ? <p lang="en" className="mt-1 text-sm italic text-[var(--dim)]">{text}</p> : null;
}

function SceneView({ scene, icons, english, voices }: { scene: Scene; icons: Map<string, string | null>; english: boolean; voices: Voices }) {
  const first = scene.lines[0]?.who;
  return (
    <section className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-3 border-b border-[var(--border)]">
        <h3 className="font-extrabold text-[var(--text)]">{scene.title}</h3>
        <PlayButton voices={voices} queue={scene.lines.map((l) => l.audio)} label={scene.title} />
      </div>
      <ol className="space-y-3">
        {scene.lines.map((line) => {
          const left = line.who === first;
          return (
            <li key={line.audio} className={`flex items-start gap-2 ${left ? "pr-8" : "flex-row-reverse pl-8"}`}>
              <Portrait url={icons.get(line.who)} name={line.who} />
              <div
                aria-current={voices.now === line.audio || undefined}
                className={`min-w-0 rounded-xl border bg-[var(--surface-2)] px-3 py-2 ${voices.now === line.audio ? "border-[var(--accent)]" : "border-transparent"}`}
              >
                <Link to={heroPath({ name: line.who })} className="text-xs font-bold text-[var(--dim)] hover:underline">{line.who}</Link>
                <p className="leading-snug text-[var(--text)]">{line.pt}</p>
                <Original show={english} text={line.en} />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Quote({ title, line, english, voices }: { title?: string; line: Line; english: boolean; voices: Voices }) {
  return (
    <li className="flex items-start justify-between gap-3 border-t border-[var(--border)] py-3">
      <div className="min-w-0">
        {title && <p className="text-xs font-bold text-[var(--dim)]">{title}</p>}
        <p className="leading-snug text-[var(--text)]">{line.pt}</p>
        <Original show={english} text={line.en} />
      </div>
      <PlayButton voices={voices} queue={[line.audio]} label={title ?? line.pt} />
    </li>
  );
}

export function Dialogues() {
  const { params } = useRoute();
  const voices = useVoices();
  const [english, setEnglish] = useState(false);
  const roster = useHeroRoster();
  const icons = useMemo(() => new Map((roster.data?.heroes ?? []).map((h) => [h.name, h.iconUrl])), [roster.data]);
  const theme = THEMES.find((t) => t.id === params.get("tema")) ?? THEMES[0]!;

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tema das conversas">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={t === theme}
              onClick={() => { voices.stop(); setParams({ tema: t === THEMES[0] ? null : t.id }); }}
              className={`min-h-11 rounded-xl border px-3 text-sm font-bold ${t === theme ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--dim)] hover:text-[var(--text)]"}`}
            >
              {t.title}
            </button>
          ))}
        </div>
        <label className="flex min-h-11 w-fit items-center gap-2 text-sm font-semibold text-[var(--dim)]">
          <input type="checkbox" checked={english} onChange={(e) => setEnglish(e.target.checked)} />
          Mostrar o original em inglês
        </label>
        {voices.failed && <p role="alert" className="text-sm text-[var(--red)]">Não consegui tocar esse áudio agora. Tente de novo daqui a pouco.</p>}
      </div>

      <Panel title={theme.title} note={theme.intro}>
        <div className="grid items-start gap-x-12 gap-y-10 xl:grid-cols-2 3xl:grid-cols-3">
          {theme.scenes.map((s) => <SceneView key={s.id} scene={s} icons={icons} english={english} voices={voices} />)}
        </div>
      </Panel>

      <div className="grid gap-x-12 gap-y-10 xl:grid-cols-2">
        <Panel title="As promessas dos Patronos" note="No começo da partida, o Patrono do seu time fala com cada herói e sabe exatamente o que oferecer.">
          <ul>
            {PROMISES.map((p) => <Quote key={p.audio} title={`${p.who} para ${p.to}`} line={p} english={english} voices={voices} />)}
          </ul>
        </Panel>
        <Panel title="Manchetes do New York Oracle" note="O jornal da cidade, que promete as notícias do futuro. O jornaleiro grita as manchetes na rua.">
          <ul>
            {HEADLINES.map((h) => <Quote key={h.audio} line={h} english={english} voices={voices} />)}
          </ul>
        </Panel>
      </div>

      <p className="border-t border-[var(--border)] pt-4 text-sm text-[var(--dim)]">
        Falas reais do jogo, com as vozes originais em inglês. O texto vem das legendas da Valve; a tradução, os títulos
        e a divisão por temas são do Monitor Steam.
      </p>
    </div>
  );
}
