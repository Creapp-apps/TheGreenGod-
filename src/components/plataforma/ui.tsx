import type { ComponentProps, ReactNode } from "react";

/** Piezas mínimas de formulario del panel de plataforma (mismos colores que PlatformCard). */
export const inputCls = "min-h-11 w-full rounded-xl border border-pub-line bg-white px-3 text-sm text-pub-ink focus-visible:outline-2 focus-visible:outline-m-primary";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-sm font-medium text-pub-ink">
      {label}
      {children}
      {hint ? <span className="text-xs font-normal text-pub-muted">{hint}</span> : null}
    </label>
  );
}

export function Button({ danger, ...p }: ComponentProps<"button"> & { danger?: boolean }) {
  return (
    <button
      {...p}
      className={`min-h-11 rounded-full px-5 text-sm font-semibold text-white disabled:opacity-60 ${danger ? "bg-red-700 hover:bg-red-800" : "bg-m-primary hover:bg-m-primary-dark"}`}
    />
  );
}

export function Notice({ result }: { result?: { ok: boolean; error?: string; message?: string } }) {
  if (!result) return null;
  if (!result.ok) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{result.error}</p>;
  return result.message ? <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{result.message}</p> : null;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-pub-line bg-white p-4">
      <h2 className="text-base font-semibold text-pub-ink">{title}</h2>
      {children}
    </section>
  );
}
