import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

/** Marco de las pantallas del panel de plataforma: mismo estilo que /login, sin la marca de ninguna ONG. */
export function PlatformCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-pub-mist px-4 py-10 font-pub-sans">
      <div className="tgg-rise relative w-full max-w-[420px] rounded-[28px] bg-white p-4 sm:border sm:border-pub-line sm:p-8 sm:shadow-[0_24px_60px_-28px_rgba(23,68,50,0.35)]">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex size-[76px] items-center justify-center rounded-full bg-white shadow-xs ring-1 ring-inset ring-pub-line">
            <ShieldCheck size={32} className="text-m-primary" aria-hidden />
          </div>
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
