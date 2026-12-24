import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { Game } from "./format";

/** "HH:MM" from an ISO timestamp, for the "Atualizado ..." line. */
export function formatClock(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

export function Icon({ path, className = "h-5 w-5" }: { path: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

export const ICONS = {
  refresh: "M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4 3a2 2 0 0 1-2.6 1.2l-1.5-.6a8 8 0 0 1-1.7 1l-.2 1.6a2 2 0 0 1-3.6 0l-.2-1.6a8 8 0 0 1-1.7-1l-1.5.6A2 2 0 0 1 4.6 18l.6-1.5a8 8 0 0 1-1-1.7L2.6 14.6a2 2 0 0 1 0-3.6l1.6-.2a8 8 0 0 1 1-1.7L4.6 7.6A2 2 0 0 1 6.4 5l1.5.6a8 8 0 0 1 1.7-1l.2-1.6a2 2 0 0 1 3.6 0l.2 1.6a8 8 0 0 1 1.7 1l1.5-.6a2 2 0 0 1 2.6 2.6l-.6 1.5a8 8 0 0 1 1 1.7l1.6.2a2 2 0 0 1 0 3.6l-1.6.2a8 8 0 0 1-1 1.7l.6 1.5Z",
  download: "M12 3v12m0 0 4-4m-4 4-4-4M4 21h16",
  share: "M12 3v13m0-13L8 7m4-4 4 4M5 13v8h14v-8",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  x: "M6 6l12 12M18 6L6 18",
  external: "M14 4h6v6m0-6L10 14M20 14v6H4V4h6",
  trophy: "M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0V4Zm0 1H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4",
  card: "M4 5h16v14H4zM4 10h16",
  film: "M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2ZM7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4",
  gamepad:
    "M6 9h12a4 4 0 0 1 4 4v2a3 3 0 0 1-5.4 1.8L15 15H9l-1.6 1.8A3 3 0 0 1 2 15v-2a4 4 0 0 1 4-4Zm1 3v4M5 14h4m7-2h.01M18 14h.01",
  volume: "M11 5 6 9H2v6h4l5 4V5Zm4.5 2.5a5 5 0 0 1 0 9M18 5a9.5 9.5 0 0 1 0 14",
  volumeOff: "M11 5 6 9H2v6h4l5 4V5Zm11 4-6 6m0-6 6 6",
  play: "m6 4 14 8-14 8V4Z",
  chart: "M18 20v-10M12 20V4M6 20v-6",
  book: "M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2zM22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z",
  scale:
    "M12 4v16M8 20h8M4 6h16M6 6 3.2 11M6 6l2.8 5M2.5 11h7M18 6l-2.8 5M18 6l2.8 5M14.5 11h7",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  shield: "M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3Z",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9",
  chevronDown: "m6 9 6 6 6-6",
};

// Steam brand glyph (Simple Icons, CC0) — filled path, recolored via
// currentColor. Used for the TopBar mark and the page watermark.
export const STEAM_LOGO_PATH =
  "M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.456-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z";

export function SteamMark({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d={STEAM_LOGO_PATH} />
    </svg>
  );
}

/** Small leading-icon slot for section labels (h-4 w-4 visual size). */
export function LabelIcon({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[var(--accent)]">
      {children}
    </span>
  );
}

export function CapsuleThumb({ game, className = "h-16 w-11" }: { game: Game; className?: string }) {
  if (game.capsuleUrl) {
    return (
      <img
        src={game.capsuleUrl}
        alt={`Capa de ${game.name}`}
        className={`${className} shrink-0 rounded-lg object-cover`}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={`${className} flex shrink-0 items-center justify-center rounded-lg bg-[var(--surface-2)] font-mono text-lg font-bold text-[var(--dim)]`}
      aria-hidden="true"
    >
      {game.name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
      <h2 className="text-lg font-extrabold tracking-tight text-[var(--text)]">{children}</h2>
      {right}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  size = "default",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** "wide" gives detail dialogs (game detail) room on desktop. */
  size?: "default" | "wide";
}) {
  const wide = size === "wide";
  // <dialog> nativo: prende o foco, fecha no Esc e devolve o foco ao sair.
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="m-0 flex h-dvh max-h-none w-full max-w-none items-end justify-center bg-transparent p-0 text-[var(--text)] backdrop:bg-black/60 sm:items-center sm:p-6"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => {
        // O Chrome fecha sozinho no segundo Esc seguido.
        if (e.target === ref.current && !ref.current.open) onClose();
      }}
    >
      <div
        className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] pb-safe sm:rounded-3xl ${
          wide ? "sm:max-w-6xl" : "max-w-lg"
        }`}
      >
        <div
          className={`sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-5 py-4 ${
            wide ? "sm:px-8" : ""
          }`}
        >
          <h2 className="min-w-0 truncate text-lg font-extrabold text-[var(--text)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--border)]"
          >
            <Icon path={ICONS.x} />
          </button>
        </div>
        <div className={`px-5 pb-6 ${wide ? "sm:px-8 sm:pb-8" : ""}`}>{children}</div>
      </div>
    </dialog>
  );
}

/** Aviso curto. Fica na camada do topo, acima de um <dialog> já aberto. */
export function Toast({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => ref.current?.showPopover(), []);
  return (
    <div
      ref={ref}
      popover="manual"
      role="status"
      className="fixed inset-x-4 bottom-20 top-auto mx-auto my-0 w-auto max-w-md rounded-2xl border-0 bg-[#101c2c] px-4 py-3.5 text-sm font-semibold text-white shadow-2xl sm:bottom-4"
    >
      {text}
    </div>
  );
}
