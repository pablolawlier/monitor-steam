import type { ReactNode } from "react";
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
};

export function CapsuleThumb({ game, className = "h-16 w-11" }: { game: Game; className?: string }) {
  if (game.capsuleUrl) {
    return (
      <img
        src={game.capsuleUrl}
        alt={`Capa de ${game.name}`}
        className={`${className} shrink-0 rounded-md object-cover`}
        loading="lazy"
      />
    );
  }
  return (
    <div
      className={`${className} flex shrink-0 items-center justify-center rounded-md bg-[var(--surface-2)] font-mono text-lg font-bold text-[var(--dim)]`}
      aria-hidden="true"
    >
      {game.name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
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
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-[var(--surface)] pb-safe sm:rounded-3xl ${
          wide ? "sm:max-w-6xl" : "max-w-lg"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`sticky top-0 z-10 flex items-center justify-between gap-3 bg-[var(--surface)] px-5 py-4 ${
            wide ? "sm:px-8" : ""
          }`}
        >
          <h2 className="min-w-0 truncate text-lg font-extrabold text-[var(--text)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text)]"
          >
            <Icon path={ICONS.x} />
          </button>
        </div>
        <div className={`px-5 pb-6 ${wide ? "sm:px-8 sm:pb-8" : ""}`}>{children}</div>
      </div>
    </div>
  );
}
