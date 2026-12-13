"use client";

import { useState, useTransition } from "react";
import { authorizeConnectionAction } from "@/app/admin/mcp/actions";
import { canAccept, canAuthorize } from "./connect-gate";

type Item = { id: string; titulo: string; texto: string };
export type ConnectScreenProps = {
  connectionId: string;
  label: string;
  person: string;
  roleLabel: string;
  version: string;
  items: Item[];
  state: "pendiente" | "activa" | "terminada";
};

const ERRORS: Record<string, string> = {
  vencida: "La conexión venció. Generá un master prompt nuevo.",
  no_encontrada: "No encontramos esta conexión. Generá un master prompt nuevo.",
  version_vieja: "El texto de las consideraciones cambió. Recargá la página y leelo de nuevo.",
  mcp_apagado: "El MCP está apagado.",
  sin_sesion: "No pudimos identificar tu sesión. Cerrá sesión y volvé a entrar.",
  no_acepto: "Tenés que marcar «Acepto».",
};

export function ConnectScreen(p: ConnectScreenProps) {
  const [opened, setOpened] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const header = (
    <div>
      <h1 className="text-lg font-semibold">MCP Conexión</h1>
      <p className="text-sm text-neutral-600">
        {p.person} ({p.roleLabel}) · asistente: <strong>{p.label}</strong>
      </p>
    </div>
  );

  if (p.state === "terminada") {
    return (
      <div className="space-y-4">
        {header}
        <p className="rounded-lg border border-neutral-200 p-4 text-sm">Esta conexión ya no es válida. Volvé a la sección MCP y generá un master prompt nuevo.</p>
      </div>
    );
  }
  if (p.state === "activa" || done) {
    return (
      <div className="space-y-4">
        {header}
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">La conexión ya está autorizada. Tu asistente puede empezar a consultar. Termina sola si cerrás sesión o por inactividad.</p>
      </div>
    );
  }
  const busy = pending;
  return (
    <div className="space-y-4">
      {header}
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
      <button
        type="button"
        disabled={!canAuthorize({ opened, accepted, busy })}
        onClick={() =>
          start(async () => {
            const r = await authorizeConnectionAction({ id: p.connectionId, consentVersion: p.version, accepted });
            if (r.ok) setDone(true);
            else setError(ERRORS[r.error ?? ""] ?? "No pudimos autorizar la conexión.");
          })
        }
        className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
      >
        Autorizar conexión
      </button>
    </div>
  );
}
