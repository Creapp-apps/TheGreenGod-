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

// Pantalla de autorización de un asistente que se conecta solo (flujo OAuth): marca de la ONG, quién pide y a dónde vuelve.
export function OAuthScreen(p: OAuthScreenProps) {
  const [opened, setOpened] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const go = (deny: boolean) =>
    start(async () => {
      const r = await approveOAuthAction({ params: p.params, consentVersion: p.version, accepted, deny });
      if (r.ok && r.redirectTo) {
        setSent(true);
        window.location.assign(r.redirectTo);
      } else setError(ERRORS[r.error ?? ""] ?? "No pudimos autorizar la conexión.");
    });

  return (
    <div className="mx-auto max-w-xl space-y-5 p-4">
      <div className="flex items-center justify-center gap-4">
        <div className="flex size-14 items-center justify-center rounded-2xl border border-neutral-200 bg-white text-xl font-semibold" aria-hidden>
          {p.clientName.slice(0, 1).toUpperCase()}
        </div>
        <span aria-hidden className="text-neutral-400">⟷</span>
        {p.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.logoUrl} alt={p.orgName} className="h-14 w-auto max-w-40 object-contain" />
        ) : (
          <div className="flex size-14 items-center justify-center rounded-2xl border border-neutral-200 bg-white text-xl font-semibold" aria-hidden>
            {p.orgName.slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
      <div className="text-center">
        <h1 className="text-lg font-semibold">
          {p.clientName} quiere conectarse a {p.orgName}
        </h1>
        <p className="text-sm text-neutral-600">
          Vas a autorizarlo como {p.person} ({p.roleLabel}). Solo podrá ver lo que tu rol puede ver, y cada cambio te lo propone para que lo apruebes acá.
        </p>
        <p className="mt-1 text-xs text-neutral-500">
          Al autorizar, vuelve a: <strong>{p.destination}</strong>. Si no reconocés ese sitio, cancelá.
        </p>
      </div>
      <section className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
        <button type="button" onClick={() => setOpened(true)} aria-expanded={opened} className="text-sm font-semibold underline">
          Consideraciones a tener en cuenta
        </button>
        {opened ? (
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            {p.items.map((i) => (
              <li key={i.id}>
                <strong>{i.titulo}.</strong> {i.texto}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-neutral-500">Abrí y leé las consideraciones para poder aceptar.</p>
        )}
      </section>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={accepted} disabled={!canAccept({ opened })} onChange={(e) => setAccepted(e.target.checked)} className="mt-1" />
        <span>Leí las consideraciones y acepto que los datos que consulte el asistente salen de la plataforma hacia su proveedor.</span>
      </label>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {sent ? <p className="text-sm text-emerald-800">Listo. Volviendo a {p.clientName}…</p> : null}
      <div className="flex gap-3">
        <button type="button" disabled={!canAuthorize({ opened, accepted, busy: pending || sent })} onClick={() => go(false)} className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          Autorizar conexión
        </button>
        <button type="button" disabled={pending || sent} onClick={() => go(true)} className="rounded-md border border-neutral-300 px-4 py-2 text-sm disabled:opacity-50">
          Cancelar
        </button>
      </div>
    </div>
  );
}
