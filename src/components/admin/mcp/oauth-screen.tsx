"use client";

import { useState, useTransition } from "react";
import { approveOAuthAction } from "@/app/admin/mcp/actions";
import { canAccept, canAuthorize } from "./connect-gate";

type Item = { id: string; titulo: string; texto: string };
export type OAuthScreenProps = {
  params: Record<string, string>;
  clientName: string;
  destination: string;
  orgName: string;
  logoUrl: string | null;
  person: string;
  roleLabel: string;
  version: string;
  items: Item[];
};

const ERRORS: Record<string, string> = {
  version_vieja: "El texto de las consideraciones cambió. Recargá la página y leelo de nuevo.",
  mcp_apagado: "El MCP está apagado en esta organización.",
  sin_sesion: "No pudimos identificar tu sesión. Cerrá sesión y volvé a entrar.",
  no_acepto: "Tenés que marcar «Acepto».",
  demasiadas: "Ya tenés 3 conexiones activas. Revocá una en la sección MCP.",
};

const PUEDE = ["Consultar la información que tu rol ya puede ver", "Proponerte cambios, que solo se aplican si los aprobás vos"];
const NO_PUEDE = ["Borrar nada", "Cambiar datos sin tu aprobación", "Seguir conectado si cerrás sesión o pasa el tiempo sin uso"];

function Tile({ children }: { children: React.ReactNode }) {
  return <div className="flex size-20 items-center justify-center rounded-3xl border border-pub-line bg-white shadow-[0_10px_30px_-18px_color-mix(in_srgb,var(--color-pub-green-800)_45%,transparent)]">{children}</div>;
}

function ClientMark({ name }: { name: string }) {
  if (/^claude/i.test(name)) {
    // Destello de Claude: rayos de largo desparejo, en el naranja de la marca. Aproximación dibujada acá (no hay archivo oficial en el repo).
    const rays = [[0, 10], [30, 7], [58, 9.5], [90, 7.5], [120, 10], [148, 7], [180, 9.5], [210, 7.5], [238, 10], [268, 7], [298, 9.5], [328, 7.5]];
    return (
      <svg viewBox="0 0 48 48" className="size-12" aria-hidden>
        {rays.map(([deg, len]) => (
          <rect key={deg} x="22" y={24 - 4 - len} width="4" height={len + 2} rx="2" fill="#D97757" transform={`rotate(${deg} 24 24)`} />
        ))}
        <circle cx="24" cy="24" r="5" fill="#D97757" />
      </svg>
    );
  }
  return <span className="text-3xl font-semibold text-pub-ink">{name.slice(0, 1).toUpperCase()}</span>;
}

// Pantalla de autorización de un asistente que se conecta solo (OAuth). Es una puerta: sin menú, un solo camino.
export function OAuthScreen(p: OAuthScreenProps) {
  const [opened, setOpened] = useState(false);
  const [read, setRead] = useState(false); // abrió el texto alguna vez: plegarlo después no le quita el «Acepto»
  const [accepted, setAccepted] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const busy = pending || sent;

  const go = (deny: boolean) =>
    start(async () => {
      const r = await approveOAuthAction({ params: p.params, consentVersion: p.version, accepted, deny });
      if (r.ok && r.redirectTo) {
        setSent(true);
        // Un momento para ver el aviso antes de volver al asistente.
        const to = r.redirectTo;
        setTimeout(() => window.location.assign(to), 1600);
      } else setError(ERRORS[r.error ?? ""] ?? "No pudimos autorizar la conexión.");
    });

  return (
    <div data-gate className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-pub-mist px-4 py-8 font-pub-sans">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,color-mix(in_srgb,var(--color-pub-green-600)_16%,transparent),transparent_70%),radial-gradient(40%_35%_at_85%_100%,color-mix(in_srgb,var(--color-pub-lime)_12%,transparent),transparent_70%)]"
      />
      <div className="tgg-rise relative w-full max-w-[560px] rounded-[28px] bg-white p-6 sm:border sm:border-pub-line sm:p-9 sm:shadow-[0_24px_60px_-28px_color-mix(in_srgb,var(--color-pub-green-800)_35%,transparent)]">
        <div className="flex items-center justify-center gap-3 sm:gap-5" aria-hidden>
          <Tile>
            <ClientMark name={p.clientName} />
          </Tile>
          <div className="flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-pub-green-600/30" />
            <span className="size-1.5 rounded-full bg-pub-green-600/60" />
            <span className="size-2 rounded-full bg-pub-green-600" />
            <span className="size-1.5 rounded-full bg-pub-green-600/60" />
            <span className="size-1.5 rounded-full bg-pub-green-600/30" />
          </div>
          <Tile>
            {p.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.logoUrl} alt="" className="max-h-14 w-auto max-w-16 object-contain" />
            ) : (
              <span className="text-3xl font-semibold text-pub-ink">{p.orgName.slice(0, 1).toUpperCase()}</span>
            )}
          </Tile>
        </div>

        <div className="mt-6 space-y-2 text-center">
          <h1 className="font-(family-name:--font-pub-serif) text-[28px] font-semibold leading-9 text-pub-ink">
            {p.clientName} quiere conectarse a {p.orgName}
          </h1>
          <p className="text-sm text-pub-muted">
            Vas a autorizarlo como <strong className="text-pub-ink">{p.person}</strong> · {p.roleLabel}
          </p>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-pub-line bg-pub-mist/60 p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-pub-green-800">Podrá</p>
            <ul className="space-y-1.5 text-sm text-pub-ink">
              {PUEDE.map((t) => (
                <li key={t} className="flex gap-2">
                  <span aria-hidden className="text-pub-green-600">✓</span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border border-pub-line bg-pub-mist/60 p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-red-800">No podrá</p>
            <ul className="space-y-1.5 text-sm text-pub-ink">
              {NO_PUEDE.map((t) => (
                <li key={t} className="flex gap-2">
                  <span aria-hidden className="text-red-700">✕</span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-pub-muted">
          Al autorizar, vuelve a <strong className="text-pub-ink">{p.destination}</strong>. Si no reconocés ese sitio, cancelá.
        </p>

        <section className="mt-5 rounded-2xl border border-pub-line p-4">
          <button type="button" onClick={() => {
              setOpened((o) => !o);
              setRead(true);
            }} aria-expanded={opened} className="flex w-full items-center justify-between text-left text-sm font-semibold text-pub-ink">
            Consideraciones a tener en cuenta
            <span aria-hidden className={`text-pub-green-800 transition-transform ${opened ? "rotate-180" : ""}`}>⌄</span>
          </button>
          <div className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${opened ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`} aria-hidden={!opened}>
            <div className="overflow-hidden">
              <ol className="mt-3 max-h-56 list-decimal space-y-3 overflow-y-auto pl-5 pr-1 text-sm text-pub-ink">
                {p.items.map((i) => (
                  <li key={i.id}>
                    <strong>{i.titulo}.</strong> {i.texto}
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <p className={`text-sm text-pub-muted transition-all duration-300 ${opened ? "mt-0 h-0 overflow-hidden opacity-0" : "mt-2 opacity-100"}`}>Abrilas y leelas para poder aceptar.</p>
        </section>

        <label className="mt-4 flex items-start gap-3 text-sm text-pub-ink">
          <input type="checkbox" checked={accepted} disabled={!canAccept({ opened: read })} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-pub-green-800)]" />
          <span>Leí las consideraciones y acepto que los datos que consulte el asistente salen de la plataforma hacia su proveedor.</span>
        </label>

        {error ? (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-3">
          <button type="button" disabled={!canAuthorize({ opened: read, accepted, busy })} onClick={() => go(false)} className="min-h-12 w-full rounded-full bg-pub-green-800 px-5 text-base font-semibold text-white transition hover:bg-pub-green-600 disabled:opacity-45">
            {pending ? "Autorizando…" : "Autorizar conexión"}
          </button>
          <button type="button" disabled={busy} onClick={() => go(true)} className="min-h-11 w-full rounded-full px-5 text-sm font-semibold text-pub-muted hover:text-pub-ink disabled:opacity-45">
            Cancelar
          </button>
        </div>
      </div>

      {sent ? (
        <div role="status" aria-live="polite" className="tgg-toast-backdrop fixed inset-0 z-50 flex items-center justify-center bg-pub-green-800/25 px-4 backdrop-blur-sm">
          <div className="tgg-toast-card relative w-full max-w-xs rounded-[28px] bg-white px-6 pb-7 pt-8 text-center shadow-[0_30px_80px_-20px_color-mix(in_srgb,var(--color-pub-green-800)_55%,transparent)]">
            <svg viewBox="0 0 52 52" className="mx-auto size-20" aria-hidden>
              <circle className="tgg-toast-ring" cx="26" cy="26" r="23" fill="none" stroke="var(--color-pub-green-600)" strokeWidth="3" />
              <path className="tgg-toast-tick" d="M15 27l8 8 14-16" fill="none" stroke="var(--color-pub-green-800)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="mt-3 font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">¡Conectado!</p>
            <p className="mt-1 text-sm text-pub-muted">Volviendo a {p.clientName}…</p>
            <div className="mt-4 flex justify-center gap-1.5" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="tgg-toast-dot size-2 rounded-full bg-pub-green-600" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
            </div>
          </div>
        </div>
      ) : null}
      <style>{`
        @keyframes tgg-toast-in { 0% { opacity: 0; transform: translateY(48px) scale(.92); } 60% { opacity: 1; transform: translateY(-8px) scale(1.02); } 100% { opacity: 1; transform: translateY(0) scale(1); } }
        @keyframes tgg-toast-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes tgg-toast-draw { to { stroke-dashoffset: 0; } }
        @keyframes tgg-toast-bounce { 0%, 100% { transform: translateY(0); opacity: .5; } 50% { transform: translateY(-6px); opacity: 1; } }
        .tgg-toast-backdrop { animation: tgg-toast-fade .3s ease-out both; }
        .tgg-toast-card { animation: tgg-toast-in .7s cubic-bezier(.22,1,.36,1) both; }
        .tgg-toast-ring { stroke-dasharray: 145; stroke-dashoffset: 145; animation: tgg-toast-draw .6s .25s ease-out forwards; }
        .tgg-toast-tick { stroke-dasharray: 40; stroke-dashoffset: 40; animation: tgg-toast-draw .4s .7s ease-out forwards; }
        .tgg-toast-dot { animation: tgg-toast-bounce .9s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .tgg-toast-card, .tgg-toast-backdrop, .tgg-toast-dot { animation: none; } .tgg-toast-ring, .tgg-toast-tick { animation: none; stroke-dashoffset: 0; } }
      `}</style>
    </div>
  );
}
