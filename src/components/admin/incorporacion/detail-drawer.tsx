"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Check, ClipboardList, Copy, MessageCircle, Phone, X } from "lucide-react";
import { DatosTramiteDialog } from "@/components/admin/datos-tramite-dialog";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { assignCard, moveCard, updateNotes, type BoardCard } from "@/app/admin/incorporacion/actions";
import { moveErrorMessage } from "@/lib/incorporacion/messages";
import { isPlanConfigured, renderMensaje, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import { BOARD_STEPS, type OnboardingStep } from "@/lib/incorporacion/steps";
import { whatsappUrl } from "@/lib/incorporacion/whatsapp";
import { cn } from "@/lib/utils";
import { STEP_LABEL, daysIn } from "@/components/admin/incorporacion/card";

const TIMELINE: OnboardingStep[] = [...BOARD_STEPS, "activa"];

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

/** Ficha de una persona en incorporación: dónde está, qué decirle, a quién le toca y el cobro del alta. */
export function DetailDrawer({
  card,
  plan,
  assignees,
  onClose,
  onConvert,
  onChanged,
}: {
  card: BoardCard;
  plan: IncorporacionPlan;
  assignees: { id: string; full_name: string | null }[];
  onClose: () => void;
  onConvert: (card: BoardCard) => void;
  onChanged: () => void;
}) {
  const [notes, setNotes] = useState(card.notes ?? "");
  const [assigned, setAssigned] = useState(card.assigned_to ?? "");
  const [copied, setCopied] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [datosOpen, setDatosOpen] = useState(false);
  const [pending, start] = useTransition();
  const [now] = useState(() => Date.now());

  const firstName = card.name.split(/\s+/)[0] || card.name;
  const mensaje = renderMensaje(plan, { nombre: firstName });
  const wa = whatsappUrl(card.phone, mensaje);
  const current = TIMELINE.indexOf(card.step);
  const open = BOARD_STEPS.includes(card.step);

  async function copy() {
    try {
      await navigator.clipboard.writeText(mensaje);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus("No pudimos copiar. Seleccioná el texto y copialo a mano.");
    }
  }

  function saveNotes() {
    setStatus(null);
    start(async () => {
      const res = await updateNotes(card.id, notes);
      setStatus(res.ok ? "Notas guardadas." : "No pudimos guardar las notas.");
      if (res.ok) onChanged();
    });
  }

  function discard(close: (after?: unknown) => void) {
    setStatus(null);
    start(async () => {
      const res = await moveCard(card.id, "descartada", reason);
      if (!res.ok) return setStatus(moveErrorMessage(res.error));
      close(onChanged);
    });
  }

  function changeAssignee(value: string) {
    setAssigned(value);
    setStatus(null);
    start(async () => {
      const res = await assignCard(card.id, value || null);
      if (!res.ok) setStatus("No pudimos cambiar el responsable.");
      else onChanged();
    });
  }

  return (
    <AnimatedModal onClose={onClose} label={`Incorporación de ${card.name}`} maxWidth="max-w-lg">
      {(close) => (
        <div className="space-y-6 p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{card.name}</h2>
              {card.phone && (
                <a href={`tel:${card.phone}`} className="mt-0.5 inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:underline">
                  <Phone className="size-3.5" aria-hidden /> {card.phone}
                </a>
              )}
            </div>
            <button type="button" onClick={() => close()} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>

          <section className="space-y-3 rounded-xl border border-neutral-200 p-3 text-sm" aria-label="Estado del trámite">
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
              <dt className="text-neutral-500">Canal</dt>
              <dd>{card.channel === "whatsapp" ? "WhatsApp" : card.channel === "instagram" ? `Instagram${card.handle ? ` · ${card.handle}` : ""}` : "Sin chat asociado"}</dd>
              <dt className="text-neutral-500">Teléfono</dt>
              <dd>{card.phone ?? <span className="text-neutral-500">Sin cargar: pedíselo por el chat</span>}</dd>
              <dt className="text-neutral-500">Email</dt>
              <dd className="break-all">{card.email ?? <span className="text-neutral-500">Sin cargar</span>}</dd>
              <dt className="text-neutral-500">Declaración Jurada</dt>
              <dd className={card.dj_firmada ? "font-medium text-emerald-700" : "font-medium text-amber-700"}>
                {card.dj_firmada ? "Firmada" : "Todavía no la firmó"}
              </dd>
              {!card.dj_firmada && card.datos_total > 0 && (
                <>
                  <dt className="text-neutral-500">Datos</dt>
                  <dd>
                    {card.datos_completos} de {card.datos_total} cargados
                    {card.faltan.length > 0 && <span className="block text-xs text-amber-700">Falta: {card.faltan.join(", ")}</span>}
                  </dd>
                </>
              )}
            </dl>
            <div className="flex flex-wrap gap-2">
              <WhatsappButton phone={card.phone} text={mensaje} label="Escribirle por WhatsApp" />
              {card.conversation_id && !card.dj_firmada && (
                <button
                  type="button"
                  onClick={() => setDatosOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50"
                >
                  <ClipboardList className="size-4" aria-hidden /> Ver datos del trámite
                </button>
              )}
            </div>
          </section>

          {datosOpen && card.conversation_id && (
            <DatosTramiteDialog conversationId={card.conversation_id} name={card.name} onClose={() => setDatosOpen(false)} />
          )}

          <ol className="space-y-1.5" aria-label="Pasos de la incorporación">
            {TIMELINE.map((s, i) => {
              const done = card.step === "descartada" ? false : i < current;
              const here = i === current;
              return (
                <li key={s} className={cn("flex items-center gap-2 text-sm", !done && !here && "text-neutral-400")}>
                  <span
                    className={cn(
                      "grid size-5 place-items-center rounded-full border text-[10px]",
                      done && "border-emerald-600 bg-emerald-600 text-white",
                      here && "border-neutral-900 bg-neutral-900 text-white",
                    )}
                  >
                    {done ? <Check className="size-3" aria-hidden /> : i + 1}
                  </span>
                  <span className={cn(here && "font-medium text-neutral-900")}>{STEP_LABEL[s]}</span>
                  {here && <span className="text-xs text-neutral-500">· hace {daysIn(card, now)} d</span>}
                </li>
              );
            })}
            {card.step === "descartada" && <li className="text-sm text-neutral-500">Descartada.</li>}
          </ol>

          {open && !card.member_id && (
            <div className="space-y-1 rounded-xl bg-neutral-50 p-3 text-sm">
              <button
                type="button"
                onClick={() => onConvert(card)}
                className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white"
              >
                Convertir a socio
              </button>
              <p className="text-xs text-neutral-500">Cuando termina el trámite: la persona pasa a socio y la tarjeta se cierra.</p>
            </div>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-medium text-neutral-600">Mensaje con las condiciones (para enviarle)</h3>
            {!isPlanConfigured(plan) && (
              <p className="text-xs text-amber-700">Todavía no cargaste el alta y la membresía mensual: el mensaje dice «a confirmar».</p>
            )}
            <pre className="whitespace-pre-wrap rounded-md border border-neutral-200 bg-neutral-50 p-3 font-sans text-sm">{mensaje}</pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={copy}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50"
              >
                {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied ? "Copiado" : "Copiar"}
              </button>
              {wa ? (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50"
                >
                  <MessageCircle className="size-4" aria-hidden /> Abrir en WhatsApp
                </a>
              ) : (
                <span className="self-center text-xs text-neutral-500">Sin teléfono cargado: pedíselo primero.</span>
              )}
            </div>
          </section>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600">Responsable</span>
            <select className={input} value={assigned} disabled={pending} onChange={(e) => changeAssignee(e.target.value)}>
              <option value="">Sin responsable</option>
              {assignees.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name?.trim() || "Sin nombre"}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600">Notas</span>
            <textarea className={input} rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={pending || notes.trim() === (card.notes ?? "").trim()}
              onClick={saveNotes}
              className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Guardar notas
            </button>
            {card.member_id && (
              <Link href={`/admin/socios/${card.member_id}`} className="text-sm underline hover:text-neutral-900">
                Ver ficha de socio
              </Link>
            )}
          </div>
          {status && (
            <p role="status" className="text-sm text-neutral-600">
              {status}
            </p>
          )}

          {open && (
            <section className="space-y-2 border-t border-neutral-100 pt-4">
              {!discarding ? (
                <button type="button" onClick={() => setDiscarding(true)} className="text-sm text-neutral-500 underline hover:text-neutral-900">
                  No avanza: descartar
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-neutral-600">
                    La tarjeta pasa a «Cerradas».
                    {card.member_id ? " El socio queda como está: si no va a continuar, marcalo como inactivo desde su ficha." : ""}
                  </p>
                  <input
                    className={input}
                    placeholder="Motivo (opcional)"
                    maxLength={300}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => discard(close)}
                      className="rounded-md bg-red-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                    >
                      Descartar
                    </button>
                    <button type="button" onClick={() => setDiscarding(false)} className="rounded-md border border-neutral-200 px-3 py-2 text-sm">
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </AnimatedModal>
  );
}
