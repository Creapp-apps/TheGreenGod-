import type { ReactNode } from "react";

/** Marco de las pantallas del panel de plataforma: mismo estilo que /login, con el logo y los colores de MiONG, sin la marca de ninguna ONG. */
export function PlatformCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-pub-mist px-4 py-10 font-pub-sans">
      <div className="tgg-rise relative w-full max-w-[420px] rounded-[28px] bg-white p-4 sm:border sm:border-pub-line sm:p-8 sm:shadow-[0_24px_60px_-28px_color-mix(in_srgb,var(--color-pub-green-800)_35%,transparent)]">
        <div className="flex flex-col items-center gap-4 text-center">
          {/* Logo estático de MiONG (public/miong, copia provisoria hasta el SVG definitivo). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/miong/logo-texto.png" alt="MiONG" width={1835} height={512} className="h-12 w-auto max-w-[12rem] object-contain" />
          <div className="space-y-1.5">
            <h1 className="font-(family-name:--font-pub-serif) text-[30px] font-semibold leading-9 text-pub-ink">{title}</h1>
            {subtitle ? <p className="text-sm text-pub-muted">{subtitle}</p> : null}
          </div>
        </div>
        <div className="my-6 h-px w-full bg-pub-line" />
        {children}
      </div>
    </main>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      {message}
    </p>
  );
}
