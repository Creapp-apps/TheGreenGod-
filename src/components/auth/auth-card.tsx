import Image from "next/image";
import type { ReactNode } from "react";

/** Marco de las pantallas de acceso (recuperar, invitación): mismo fondo, card y logo que /login. */
export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-pub-mist px-4 py-10 font-pub-sans">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(44,117,84,0.16),transparent_70%),radial-gradient(40%_35%_at_85%_100%,rgba(184,242,74,0.12),transparent_70%)]"
      />
      <div className="tgg-rise relative w-full max-w-[420px] rounded-[28px] bg-white p-4 sm:border sm:border-pub-line sm:p-8 sm:shadow-[0_24px_60px_-28px_rgba(23,68,50,0.35)]">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="relative flex size-24 items-center justify-center rounded-full bg-gradient-to-b from-pub-green-100 to-transparent">
            <div className="flex size-[76px] items-center justify-center rounded-full bg-white shadow-xs ring-1 ring-inset ring-pub-line">
              <Image src="/logo-thegreengod.png" alt="The Green God" width={800} height={614} priority className="h-12 w-auto" />
            </div>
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

/** Link con el estilo `secondary` del kit (el verde de "Olvidé mi contraseña"). */
export const AUTH_LINK =
  "flex min-h-11 w-full items-center justify-center rounded-full px-4 py-2 text-base font-semibold text-m-primary hover:text-m-primary-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-m-primary";
