// Instalar o app no celular: o convite do próprio navegador quando ele
// existe (Chrome, Edge, Samsung) ou o passo a passo (iPhone e os demais).

import { useEffect, useState, type ReactNode } from "react";
import { ICONS, Icon, Modal } from "./ui";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const CHANGED = "monitor-steam:install";
let invite: InstallPromptEvent | null = null;
let installed = false;

/** Chamado antes do React: o navegador só oferece o convite uma vez, cedo. */
export function setupInstall(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    invite = event as InstallPromptEvent;
    window.dispatchEvent(new Event(CHANGED));
  });
  window.addEventListener("appinstalled", () => {
    invite = null;
    installed = true;
    window.dispatchEvent(new Event(CHANGED));
  });
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    // Sem ele o app funciona igual; só perde o aviso de "sem internet".
    window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
  }
}

/** O iPad se apresenta como Mac; o toque entrega. */
const isApple = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isPhone = (): boolean => isApple() || /Android/.test(navigator.userAgent);
const isOpenAsApp = (): boolean => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** Só aparece no celular ou tablet, e some depois de instalado. */
export function InstallButton({ className }: { className: string }) {
  const [, refresh] = useState(0);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const update = () => refresh((n) => n + 1);
    window.addEventListener(CHANGED, update);
    return () => window.removeEventListener(CHANGED, update);
  }, []);
  if (!isPhone() || isOpenAsApp() || installed) return null;

  async function install() {
    const event = invite;
    if (!event) return setHelp(true);
    // Cada convite só pode ser usado uma vez.
    invite = null;
    try {
      await event.prompt();
    } catch {
      setHelp(true);
    }
  }

  return (
    <>
      <button type="button" onClick={() => void install()} aria-label="Instalar o app" title="Instalar o app" className={className}>
        <Icon path={ICONS.download} />
        <span className="hidden lg:inline">Instalar</span>
      </button>
      {help && <InstallHelp onClose={() => setHelp(false)} />}
    </>
  );
}

function InstallHelp({ onClose }: { onClose: () => void }) {
  const steps: ReactNode[] = isApple()
    ? [
        <>Toca em <strong>Compartilhar</strong> <Icon path={ICONS.share} className="inline h-5 w-5 align-text-bottom" /> no navegador. Se não aparecer, toca antes nos três pontinhos.</>,
        <>Escolhe <strong>Adicionar à Tela de Início</strong>.</>,
        <>Toca em <strong>Adicionar</strong>. Na primeira vez que abrir pelo ícone, entra na sua conta de novo.</>,
      ]
    : [
        <>Abre o <strong>menu do navegador</strong> (os três pontinhos).</>,
        <>Escolhe <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</>,
        <>Confirma. O ícone aparece junto dos seus outros apps.</>,
      ];
  return (
    <Modal title="Instalar no celular" onClose={onClose}>
      <ol className="mt-4 space-y-4">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-base text-[var(--text)]">
            <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-sm font-extrabold text-[var(--on-accent)]">{i + 1}</span>
            <span className="min-w-0">{step}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-sm text-[var(--dim)]">
        Não achou a opção? Quem abre o link por dentro do WhatsApp ou do Instagram precisa abrir antes no {isApple() ? "Safari" : "Chrome"}.
      </p>
    </Modal>
  );
}
