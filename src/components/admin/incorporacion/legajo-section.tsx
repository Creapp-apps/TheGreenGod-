"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Circle, Download, FileText } from "lucide-react";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { confirmarLegajo, getLegajoEstado, marcarLegajoEnviado, type LegajoEstado } from "@/app/admin/incorporacion/legajo-actions";
import type { BoardCard } from "@/app/admin/incorporacion/actions";
import { cn } from "@/lib/utils";

const btn = "inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50";

/**
 * Legajo previo al alta: se arma mirando la solicitud, se completa lo que falte, se le envía a la persona y, cuando lo
 * confirma y abona el canon, pasa a socia. Mientras tanto es «en legajo» y no cuenta como socio.
 */
export function LegajoSection({
  card,
  onArmar,
  onCanon,
  onChanged,
}: {
  card: BoardCard;
  onArmar: () => void;
  onCanon: () => void;
  onChanged: () => void;
}) {
  const [estado, setEstado] = useState<LegajoEstado | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!card.member_id) return;
    let alive = true;
    getLegajoEstado(card.id)
      .then((e) => alive && setEstado(e))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [card.id, card.member_id, card.legajo?.sentAt, card.legajo?.confirmedAt]);

  function run(action: () => Promise<{ ok: boolean }>) {
    setError(null);
    start(async () => {
      const r = await action();
      if (!r.ok) return setError("No pudimos guardarlo. Probá de nuevo.");
      onChanged();
    });
  }

  if (!card.member_id) {
    return (
      <section className="space-y-2 rounded-xl border border-neutral-200 p-4 text-sm" aria-label="Legajo">
        <p className="font-medium text-neutral-900">Legajo</p>
        <p className="text-neutral-600">Armalo mirando los datos de la solicitud, completá lo que falte con la persona y enviáselo para que lo verifique. Recién cuando abone el canon pasa a ser socia.</p>
        <button type="button" onClick={onArmar} className={cn("rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800")}>
          Armar legajo
        </button>
      </section>
    );
  }

  const confirmed = estado?.confirmedAt ?? card.legajo?.confirmedAt ?? null;
  const sent = estado?.sentAt ?? card.legajo?.sentAt ?? null;
  const items = estado?.checklist?.items ?? [];
  const faltan = items.filter((i) => !i.ok);
  const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
  const mensaje = `Hola ${card.name.split(/\s+/)[0]}! Te paso tu legajo para que lo revises. Si está todo bien, avisame y seguimos con el alta.${faltan.length ? ` Nos falta: ${faltan.map((f) => f.label.toLowerCase()).join(", ")}.` : ""}`;

  return (
    <section className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm" aria-label="Legajo">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-neutral-900">Legajo {estado?.checklist ? `${estado.checklist.done}/${estado.checklist.total}` : card.legajo ? `${card.legajo.done}/${card.legajo.total}` : ""}</p>
        <span className="text-xs text-neutral-500">{confirmed ? `Confirmado el ${fecha(confirmed)}` : sent ? `Enviado el ${fecha(sent)}` : "En armado"}</span>
      </div>

      {items.length > 0 && (
        <ul className="grid gap-1 sm:grid-cols-2">
          {items.map((i) => (
            <li key={i.key} className={cn("flex items-center gap-1.5 text-xs", i.ok ? "text-emerald-700" : "text-amber-700")}>
              {i.ok ? <Check className="size-3.5" aria-hidden /> : <Circle className="size-3.5" aria-hidden />}
              {i.label}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        <Link href={`/admin/socios/${card.member_id}`} className={btn}>
          <FileText className="size-4" aria-hidden /> Editar legajo
        </Link>
        <a href={`/admin/legajo-socio/${card.member_id}?descargar=1`} className={btn}>
          <Download className="size-4" aria-hidden /> Descargar PDF
        </a>
        <WhatsappButton phone={card.phone} text={mensaje} label="Escribirle por WhatsApp" />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
        {!sent && (
          <button type="button" disabled={pending} onClick={() => run(() => marcarLegajoEnviado(card.id))} className={btn}>
            Marcar como enviado
          </button>
        )}
        {!confirmed && (
          <button type="button" disabled={pending} onClick={() => run(() => confirmarLegajo(card.id))} className={btn}>
            Legajo confirmado por la persona
          </button>
        )}
        <button type="button" disabled={pending} onClick={onCanon} className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
          Canon pagado
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </section>
  );
}
