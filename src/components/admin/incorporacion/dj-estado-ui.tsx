"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, FileSignature } from "lucide-react";
import { revokeDeclaracionJurada, type BoardCard } from "@/app/admin/incorporacion/actions";
import { DJ_ESTADO_LABEL, DJ_EVENTO_LABEL, type DjEstado, type DjLinkStatus } from "@/lib/asociacion/dj-estado";
import { cn } from "@/lib/utils";

const TONE: Record<DjEstado, string> = {
  sin_generar: "bg-neutral-100 text-neutral-700",
  vigente: "bg-emerald-100 text-emerald-900",
  vencida: "bg-amber-100 text-amber-900",
  firmada: "bg-emerald-600 text-white",
  dada_de_baja: "bg-red-100 text-red-800",
  bloqueada: "bg-red-100 text-red-800",
};

const dt = (iso: string) => new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function DjBadge({ estado }: { estado: DjEstado }) {
  return <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold", TONE[estado])}>{DJ_ESTADO_LABEL[estado]}</span>;
}

/** Línea de tiempo del enlace: cuándo se generó, vence, se firmó o se dio de baja. */
function detalle(s: DjLinkStatus, now: number): string {
  if (s.estado === "firmada" && s.firmadaAt) return `Firmada el ${dt(s.firmadaAt)}`;
  if (s.estado === "vigente" && s.venceAt) {
    const h = Math.max(0, Math.round((new Date(s.venceAt).getTime() - now) / 3_600_000));
    return `Vence el ${dt(s.venceAt)} (en ${h} h)`;
  }
  if (s.estado === "vencida" && s.venceAt) return `Venció el ${dt(s.venceAt)}`;
  if (s.estado === "dada_de_baja" && s.bajaAt) return `Dada de baja el ${dt(s.bajaAt)}`;
  if (s.estado === "bloqueada") return "Se anuló por 5 códigos incorrectos";
  return "Todavía no se generó el enlace";
}

export function DjResumen({ link, className }: { link: DjLinkStatus; className?: string }) {
  const [now] = useState(() => Date.now());
  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <DjBadge estado={link.estado} />
        <span className="text-xs text-neutral-600">{detalle(link, now)}</span>
      </div>
      {link.generadaAt && link.estado !== "firmada" && <p className="text-xs text-neutral-500">Generada el {dt(link.generadaAt)}</p>}
    </div>
  );
}

/** Historial de lo que pasó con los enlaces de esa persona (el más reciente primero). */
export function DjHistorial({ link }: { link: DjLinkStatus }) {
  if (link.eventos.length === 0) return null;
  const items = [...link.eventos].reverse();
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-neutral-600 hover:text-neutral-900">Historial ({items.length})</summary>
      <ol className="mt-1.5 space-y-1 border-l border-neutral-200 pl-3">
        {items.map((ev, i) => (
          <li key={`${ev.at}-${i}`} className="text-neutral-600">
            <span className="font-medium text-neutral-800">{DJ_EVENTO_LABEL[ev.e]}</span> · {dt(ev.at)}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function RevokeButton({ conversationId, compact = false }: { conversationId: string; compact?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function revoke() {
    if (!window.confirm("¿Dar de baja el enlace? Deja de funcionar ahora mismo aunque no haya vencido.")) return;
    setError(null);
    start(async () => {
      const r = await revokeDeclaracionJurada(conversationId);
      if (r.ok) router.refresh();
      else setError(r.error === "sin_enlace_vigente" ? "Ya no hay un enlace vigente." : "No se pudo dar de baja.");
    });
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={revoke}
        className={cn("inline-flex items-center gap-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50", compact ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm")}
      >
        <Ban className="size-3.5" aria-hidden="true" /> Dar de baja
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      )}
    </span>
  );
}

/** Control de todas las declaraciones juradas generadas: estado de cada una, de un vistazo y al día. */
export function DjOverview({ cards }: { cards: BoardCard[] }) {
  const rows = cards.filter((c) => c.conversation_id && c.dj_link.estado !== "sin_generar");
  if (rows.length === 0) return null;
  const count = (e: DjEstado) => rows.filter((c) => c.dj_link.estado === e).length;
  const summary: DjEstado[] = ["vigente", "vencida", "firmada", "dada_de_baja", "bloqueada"];
  return (
    <section aria-label="Declaraciones juradas generadas" className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <FileSignature className="size-4" aria-hidden="true" /> Declaraciones juradas generadas
        </h2>
        <span className="flex items-center gap-1.5 text-xs text-neutral-500">
          <span className="size-2 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" /> En vivo
        </span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          {summary.map((e) => (count(e) ? <span key={e} className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", TONE[e])}>{count(e)} {DJ_ESTADO_LABEL[e].toLowerCase()}{count(e) > 1 && e !== "firmada" && e !== "dada_de_baja" ? "s" : ""}</span> : null))}
        </div>
      </div>
      <ul className="divide-y divide-neutral-100">
        {rows.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{c.name}</p>
              <DjResumen link={c.dj_link} />
            </div>
            <DjBadge estado={c.dj_link.estado} />
            {c.dj_link.estado === "vigente" && c.conversation_id && <RevokeButton conversationId={c.conversation_id} compact />}
          </li>
        ))}
      </ul>
    </section>
  );
}
