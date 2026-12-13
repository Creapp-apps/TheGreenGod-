"use client";

import { useState, useTransition } from "react";
import { createConnectionAction, revokeAllAction, revokeAllMineAction, saveLimitsAction, setMcpEnabledAction } from "@/app/admin/mcp/actions";
import { AuditTable } from "./audit-table";
import { ConnectionTable } from "./connection-table";
import { ProposalsPanel, type ProposalView } from "./proposals-panel";
import type { AuditView, ConnView } from "./labels";

export type McpPanelProps = {
  isPresident: boolean;
  enabled: boolean;
  orgNotice: string;
  limits: { sessionIdleMin: number; connectionIdleMin: number };
  connections: ConnView[];
  audit: AuditView[];
  proposals: ProposalView[];
  people: { id: string; name: string }[];
  filters: { persona?: string; herramienta?: string; resultado?: string };
};

const card = "space-y-3 rounded-xl border border-neutral-200 bg-white p-4";
const btn = "rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50";
const ERRORS: Record<string, string> = {
  mcp_apagado: "El MCP está apagado: pedile a Presidencia que lo active.",
  demasiadas: "Ya tenés 3 conexiones vivas: revocá alguna antes de crear otra.",
  sin_sesion: "No pudimos identificar tu sesión. Cerrá sesión y volvé a entrar.",
  falta_aceptar: "Tenés que aceptar el aviso para activarlo.",
};

function EnableCard({ isPresident, orgNotice }: { isPresident: boolean; orgNotice: string }) {
  const [accept, setAccept] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <section className={card}>
      <h2 className="text-base font-semibold">El MCP está apagado</h2>
      <p className="text-sm text-neutral-600">Con el MCP, cada persona del equipo puede conectar un asistente de IA (Claude, Codex…) a la plataforma y pedirle cosas en lenguaje natural.</p>
      {isPresident ? (
        <>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{orgNotice}</p>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-1" />
            <span>Leí el aviso y acepto activar la conexión MCP para esta organización.</span>
          </label>
          {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
          <button
            type="button"
            className={btn}
            disabled={!accept || pending}
            onClick={() =>
              start(async () => {
                const r = await setMcpEnabledAction({ enabled: true, acceptNotice: accept });
                setError(r.ok ? null : (ERRORS[r.error ?? ""] ?? "No pudimos activarlo."));
              })
            }
          >
            Activar MCP
          </button>
        </>
      ) : (
        <p className="text-sm text-neutral-600">Pedile a Presidencia que lo active.</p>
      )}
    </section>
  );
}

function NewConnection() {
  const [label, setLabel] = useState("Claude");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ prompt: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <section className={card}>
      <h2 className="text-base font-semibold">Nueva conexión</h2>
      <p className="text-sm text-neutral-600">Generás un master prompt, lo pegás en tu asistente y después autorizás la conexión acá, en el navegador. La conexión termina sola cuando cerrás sesión o por inactividad.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          <span className="text-xs text-neutral-500">Asistente</span>
          <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} list="mcp-labels" className="rounded-md border border-neutral-300 px-2 py-2" />
          <datalist id="mcp-labels">
            <option value="Claude" />
            <option value="Codex" />
            <option value="Otro" />
          </datalist>
        </label>
        <button
          type="button"
          className={btn}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await createConnectionAction({ label });
              if (r.ok && r.masterPrompt && r.connectUrl) {
                setResult({ prompt: r.masterPrompt, url: r.connectUrl });
                setError(null);
                setCopied(false);
              } else setError(ERRORS[r.error ?? ""] ?? "No pudimos crear la conexión.");
            })
          }
        >
          Generar master prompt
        </button>
      </div>
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {result ? (
        <div className="space-y-2">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Se muestra una sola vez y vence en 10 minutos. No lo compartas ni lo pegues en otros lugares.</p>
          <textarea readOnly value={result.prompt} rows={12} className="w-full rounded-lg border border-neutral-300 bg-neutral-50 p-3 font-mono text-xs" />
          <button
            type="button"
            className={btn}
            onClick={async () => {
              await navigator.clipboard.writeText(result.prompt);
              setCopied(true);
              window.open(result.url, "_blank", "noopener");
            }}
          >
            {copied ? "Copiado · se abrió «MCP Conexión»" : "Copiar master prompt y abrir «MCP Conexión»"}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function PresidentCard({ limits }: { limits: { sessionIdleMin: number; connectionIdleMin: number } }) {
  const [s, setS] = useState(limits.sessionIdleMin);
  const [c, setC] = useState(limits.connectionIdleMin);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className={card}>
      <h2 className="text-base font-semibold">Seguridad (Presidencia)</h2>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">
          <span className="text-xs text-neutral-500">Cerrar sesión por inactividad (10–60 min)</span>
          <input type="number" min={10} max={60} value={s} onChange={(e) => setS(Number(e.target.value))} className="w-28 rounded-md border border-neutral-300 px-2 py-2" />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-neutral-500">Cortar conexión sin pedidos (5–30 min)</span>
          <input type="number" min={5} max={30} value={c} onChange={(e) => setC(Number(e.target.value))} className="w-28 rounded-md border border-neutral-300 px-2 py-2" />
        </label>
        <button type="button" className={btn} disabled={pending} onClick={() =>
            start(async () => {
              await saveLimitsAction({ sessionIdleMin: s, connectionIdleMin: c });
              setMsg("Guardado.");
            })
          }>
          Guardar
        </button>
        {msg ? <span className="text-xs text-emerald-700">{msg}</span> : null}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
        <button type="button" disabled={pending} onClick={() => start(async () => void (await revokeAllAction()))} className="rounded-md border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
          Revocar todas las conexiones
        </button>
        <button type="button" disabled={pending} onClick={() => start(async () => void (await setMcpEnabledAction({ enabled: false, acceptNotice: false })))} className="rounded-md border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
          Apagar el MCP
        </button>
      </div>
    </section>
  );
}

export function McpPanel(p: McpPanelProps) {
  const [pending, start] = useTransition();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">MCP · conexión de asistentes</h1>
        <p className="text-sm text-neutral-600">Conectá Claude, Codex u otro asistente a la plataforma. Todo pedido queda registrado.</p>
      </div>
      {!p.enabled ? (
        <EnableCard isPresident={p.isPresident} orgNotice={p.orgNotice} />
      ) : (
        <>
          <NewConnection />
          <ProposalsPanel rows={p.proposals} />
          {p.isPresident ? <PresidentCard limits={p.limits} /> : null}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">{p.isPresident ? "Conexiones de la organización" : "Tus conexiones"}</h2>
              <button type="button" disabled={pending} onClick={() => start(async () => void (await revokeAllMineAction()))} className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs hover:bg-neutral-50">
                Revocar todas las mías
              </button>
            </div>
            <ConnectionTable rows={p.connections} canRevokeOthers={p.isPresident} />
          </section>
        </>
      )}
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Auditoría de pedidos</h2>
        <AuditTable rows={p.audit} people={p.people} showPerson={p.isPresident} filters={p.filters} />
      </section>
    </div>
  );
}
