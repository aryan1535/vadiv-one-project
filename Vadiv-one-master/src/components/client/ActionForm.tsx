"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import clsx from "clsx";

type State = { ok?: boolean; error?: string; message?: string } | null;
type Action = (prev: State, fd: FormData) => Promise<State>;

export function SubmitButton({ children, className, confirm, name, value }: { children: ReactNode; className?: string; confirm?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={className ?? "btn-primary"}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending ? "Working…" : children}
    </button>
  );
}

/** A form bound to a server action, showing pending state and the result message. */
export function ActionForm({ action, children, submitLabel, className, resetOnSuccess, confirm, inline, submitClass, hideMessage }: {
  action: Action; children?: ReactNode; submitLabel?: ReactNode; className?: string; resetOnSuccess?: boolean; confirm?: string; inline?: boolean; submitClass?: string; hideMessage?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={clsx(inline ? "inline-flex items-center gap-2" : "space-y-3", className)}>
      {children}
      {submitLabel && <SubmitButton confirm={confirm} className={submitClass}>{submitLabel}</SubmitButton>}
      {!hideMessage && state?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{state.error}</p>}
      {!hideMessage && state?.ok && state.message && <p className="text-sm text-brand-700 dark:text-brand-300">{state.message}</p>}
    </form>
  );
}

/** One-click action button (approve, reject, …) carrying hidden fields. */
export function ActionButton({ action, fields, label, className, confirm }: { action: Action; fields: Record<string, string>; label: ReactNode; className?: string; confirm?: string }) {
  return (
    <ActionForm action={action} inline submitLabel={label} submitClass={className ?? "btn-secondary btn-sm"} confirm={confirm}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </ActionForm>
  );
}
