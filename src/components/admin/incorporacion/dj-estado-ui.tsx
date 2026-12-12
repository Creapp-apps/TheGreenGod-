"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, Copy, Eye, FileSignature } from "lucide-react";
import { ConfirmModal } from "@/components/admin/ui/confirm-modal";
import { revealDeclaracionJurada, revokeDeclaracionJurada, type BoardCard } from "@/app/admin/incorporacion/actions";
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
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function revoke() {
    setError(null);
    start(async () => {
      const r = await revokeDeclaracionJurada(conversationId);
      setOpen(false);
      if (r.ok) router.refresh();
      else setError(r.error === "sin_enlace_vigente" ? "Ya no hay un enlace vigente." : "No se pudo dar de baja.");
    });
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("inline-flex items-center gap-1.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50", compact ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm")}
      >
        <Ban className="size-3.5" aria-hidden="true" /> Dar de baja
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      )}
      <ConfirmModal
        open={open}
        title="¿Dar de baja el enlace?"
        message="Deja de funcionar ahora mismo, aunque no haya vencido. Si la persona todavía no firmó, vas a tener que generar un enlace nuevo."
        confirmLabel="Sí, dar de baja"
        pending={pending}
        onConfirm={revoke}
        onClose={() => setOpen(false)}
      />
    </span>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{label}</p>
        <p className="truncate font-mono text-xs text-neutral-900 select-all">{value}</p>
      </div>
      <button
        type="button"
        aria-label={`Copiar ${label.toLowerCase()}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setDone(true);
            setTimeout(() => setDone(false), 1800);
          } catch {}
        }}
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs hover:bg-neutral-100"
      >
        {done ? <Check className="size-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />} {done ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

/** Vuelve a mostrar el enlace y el código de un enlace vigente (para el equipo, por las dudas). */
export function RevealLink({ conversationId, compact = false }: { conversationId: string; compact?: boolean }) {
  const [pending, start] = useTransition();
  const [data, setData] = useState<{ url: string; code: string } | null>(null);
  const [missing, setMissing] = useState(false);
  function reveal() {
    if (data) return setData(null);
    setMissing(false);
    start(async () => {
      const r = await revealDeclaracionJurada(conversationId);
      if (r.ok) setData({ url: r.url, code: r.code });
      else setMissing(true);
    });
  }
  return (
    <span className="flex w-full flex-col gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={reveal}
        className={cn("inline-flex w-fit items-center gap-1.5 rounded-md border border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-100 disabled:opacity-50", compact ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm")}
      >
        <Eye className="size-3.5" aria-hidden="true" /> {data ? "Ocultar enlace y código" : "Ver enlace y código"}
      </button>
      {missing && (
        <span role="status" className="text-xs text-neutral-600">
          Este enlace se generó antes de que se guardara y no se puede mostrar de nuevo. Generá uno nuevo (anula el anterior).
        </span>
      )}
      {data && (
        <span className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50 p-3">
          <CopyField label="Enlace" value={data.url} />
          <CopyField label="Código de ingreso" value={data.code} />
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
            {c.dj_link.estado === "vigente" && c.conversation_id && (
              <span className="flex flex-wrap items-start gap-2">
                <RevealLink conversationId={c.conversation_id} compact />
                <RevokeButton conversationId={c.conversation_id} compact />
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
