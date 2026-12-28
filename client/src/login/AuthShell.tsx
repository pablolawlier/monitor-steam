// Moldura e peças de formulário das telas de login, cadastro e nova senha.

import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { DeadlockArt } from "./DeadlockArt";
import "./auth.css";

export function AuthShell({
  title,
  subtitle,
  brand = "Steam",
  children,
}: {
  title: string;
  subtitle: string;
  /** Só o login usa "Monitor Deadlock". */
  brand?: "Steam" | "Deadlock";
  children: ReactNode;
}) {
  return (
    <div className="auth">
      <main className="auth-panel">
        <div className="auth-column">
          <p className="auth-brand" translate="no">
            Monitor {brand}
          </p>
          <h1 className="auth-title">{title}</h1>
          <p className="auth-lead">{subtitle}</p>
          <div className="auth-body">{children}</div>
        </div>
      </main>
      <DeadlockArt />
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  action,
  ...input
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  /** Botão dentro do campo, à direita. */
  action?: ReactNode;
  ref?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const describedBy = [error ? `${id}-error` : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ");
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="auth-control">
        <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy || undefined} {...input} />
        {action}
      </div>
      {error ? (
        <p id={`${id}-error`} className="auth-field-error">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="auth-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function PasswordField(props: Omit<Parameters<typeof Field>[0], "type" | "action">) {
  const [visible, setVisible] = useState(false);
  return (
    <Field
      {...props}
      type={visible ? "text" : "password"}
      spellCheck={false}
      autoCapitalize="none"
      action={
        <button
          type="button"
          className="auth-reveal"
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? "Ocultar" : "Mostrar"}
        </button>
      }
    />
  );
}

/** Erro do formulário inteiro (o do servidor, por exemplo). */
export function FormError({ message }: { message: string }) {
  return (
    <div role="alert">
      {message ? <p className="auth-form-error">{message}</p> : null}
    </div>
  );
}

export function PrimaryButton({
  busy = false,
  children,
  ...button
}: { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...button} disabled={busy} className="auth-primary">
      <span>
        {busy ? <i className="auth-spinner animate-spin" aria-hidden="true" /> : null}
        {children}
      </span>
    </button>
  );
}
