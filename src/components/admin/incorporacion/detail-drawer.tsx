"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Check, ClipboardList, Copy, FileSignature, MessageCircle, MessageSquare, X } from "lucide-react";
import { DatosTramiteDialog } from "@/components/admin/datos-tramite-dialog";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { assignCard, generateDeclaracionJurada, getCardTwin, mergeCardIntoTwin, moveCard, updateNotes, type BoardCard, type CardTwin, type DjLinkResult } from "@/app/admin/incorporacion/actions";
import { moveErrorMessage } from "@/lib/incorporacion/messages";
import { isPlanConfigured, renderMensaje, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import { BOARD_STEPS, type OnboardingStep } from "@/lib/incorporacion/steps";
import { whatsappUrl } from "@/lib/incorporacion/whatsapp";
import { cn } from "@/lib/utils";
import { STEP_LABEL, daysIn } from "@/components/admin/incorporacion/card";
import { RequestData } from "@/components/admin/incorporacion/request-data";
import { DjHistorial, DjResumen, RevealLink, RevokeButton } from "@/components/admin/incorporacion/dj-estado-ui";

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
  const [dj, setDj] = useState<Extract<DjLinkResult, { ok: true }> | null>(null);
  const [djError, setDjError] = useState<string | null>(null);
  const [djCopied, setDjCopied] = useState(false);
  // ¿La misma persona ya hizo el trámite online? Se avisa y se puede unificar (la tarjeta pasa a su solicitud completa).
  const [twin, setTwin] = useState<CardTwin>(null);
  useEffect(() => {
    if (card.dj_firmada || card.member_id) return;
    let alive = true;
    getCardTwin(card.id)
      .then((t) => alive && setTwin(t))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [card.id, card.dj_firmada, card.member_id]);
  function mergeTwin() {
    setStatus(null);
    start(async () => {
      const r = await mergeCardIntoTwin(card.id);
      if (!r.ok) return setStatus("No pudimos unificar. Probá de nuevo.");
      setTwin(null);
      onChanged();
    });
  }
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

  function generateDj() {
    if (!card.conversation_id) return;
    const conv = card.conversation_id;
    setDjError(null);
    start(async () => {
      const res = await generateDeclaracionJurada(conv);
      if (res.ok) return setDj(res);
      setDj(null);
      setDjError(
        res.error === "datos_incompletos"
          ? `Faltan datos para armar la declaración${res.faltan?.length ? `: ${res.faltan.join(", ")}` : ""}.`
          : res.error === "dj_no_disponible"
            ? "Falta cargar razón social y CUIT de la ONG en Ajustes."
            : res.error === "demasiados_links"
              ? "Generaste demasiados enlaces en la última hora. Probá más tarde."
              : "No pudimos generar el enlace.",
      );
    });
  }

  async function copyDj() {
    if (!dj) return;
    try {
      await navigator.clipboard.writeText(dj.mensaje);
      setDjCopied(true);
      setTimeout(() => setDjCopied(false), 2000);
    } catch {
      setDjError("No pudimos copiar. Usá «Enviar por WhatsApp».");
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

  const faltan = card.faltan;
  return (
    <AnimatedModal onClose={onClose} label={`Incorporación de ${card.name}`} maxWidth="max-w-lg">
      {(close) => (
        <div className="space-y-5 p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{card.name}</h2>
              <p className="mt-0.5 text-sm text-neutral-600">
                {card.phone ? (
                  <a href={`tel:${card.phone}`} className="hover:underline">{card.phone}</a>
                ) : (
                  "Sin teléfono"
                )}
                {" · "}
                {card.channel === "whatsapp" ? "WhatsApp" : card.channel === "instagram" ? `Instagram${card.handle ? ` ${card.handle}` : ""}` : "Sin chat"}
                {open && ` · hace ${daysIn(card, now)} d en ${STEP_LABEL[card.step].toLowerCase()}`}
              </p>
            </div>
            <button type="button" onClick={() => close()} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>

          <ol className="flex items-center gap-1 text-[11px]" aria-label="Pasos de la incorporación">
            {TIMELINE.map((s2, i) => {
              const done = card.step !== "descartada" && i < current;
              const here = i === current;
              return (
                <li key={s2} className="flex flex-1 flex-col gap-1">
                  <span className={cn("h-1.5 rounded-full", done ? "bg-emerald-600" : here ? "bg-neutral-900" : "bg-neutral-200")} />
                  <span className={cn(here ? "font-medium text-neutral-900" : "text-neutral-400")}>{STEP_LABEL[s2]}</span>
                </li>
              );
            })}
          </ol>

          {twin && !card.dj_firmada && (
            <div role="status" className="space-y-2 rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 text-sm">
              <p className="font-semibold text-emerald-950">Esta persona ya hizo el trámite online</p>
              <p className="text-emerald-900">
                Encontramos otra solicitud suya con sus datos{twin.djFirmadaAt ? ` y la declaración jurada firmada el ${new Date(twin.djFirmadaAt).toLocaleDateString("es-AR")}` : ""}. Unificalas para que la tarjeta quede completa.
              </p>
              <button type="button" disabled={pending} onClick={mergeTwin} className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                Unificar con su solicitud
              </button>
            </div>
          )}

          <RequestData key={card.id} cardId={card.id} />

          {open && !card.member_id && (
            <section className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm" aria-label="Declaración jurada">
              {card.dj_firmada ? (
                <div className="space-y-1.5">
                  <p className="font-medium text-emerald-700">✓ Declaración jurada firmada. Lista para darse de alta.</p>
                  <DjResumen link={card.dj_link} />
                  <DjHistorial link={card.dj_link} />
                </div>
              ) : (
                <>
                  <p className="font-medium text-amber-700">Falta la declaración jurada</p>
                  {card.dj_link.estado !== "sin_generar" && (
                    <div className="space-y-2 rounded-lg border border-neutral-200 bg-white p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Enlace de firma</p>
                      <DjResumen link={card.dj_link} />
                      {card.dj_link.estado === "vigente" && card.conversation_id && (
                        <div className="space-y-2">
                          <RevealLink conversationId={card.conversation_id} />
                          <RevokeButton conversationId={card.conversation_id} />
                        </div>
                      )}
                      <DjHistorial link={card.dj_link} />
                    </div>
                  )}
                  {card.datos_total > 0 && (
                    <p className="text-neutral-600">
                      Datos: {card.datos_completos} de {card.datos_total}
                      {faltan.length > 0 && <span className="block text-xs text-amber-700">Falta: {faltan.join(", ")}</span>}
                    </p>
                  )}
                  {card.conversation_id ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={generateDj}
                      className="inline-flex items-center gap-1.5 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-60"
                    >
                      <FileSignature className="size-4" aria-hidden /> {dj ? "Generar uno nuevo" : "Generar Declaración Jurada"}
                    </button>
                  ) : (
                    <p className="text-xs text-neutral-500">Sin chat asociado: no se puede generar el enlace.</p>
                  )}
                  {djError && <p role="alert" className="text-xs text-red-600">{djError}</p>}
                  {dj && (
                    <div className="space-y-2 rounded-lg bg-neutral-50 p-3">
                      <p className="text-xs text-neutral-600">
                        Enlace privado de un solo uso (vence el {new Date(dj.expiresAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}). Código de ingreso:
                      </p>
                      <p className="font-mono text-2xl font-semibold tracking-[.3em]">{dj.code}</p>
                      <p className="text-xs text-neutral-500">El código se muestra solo ahora. Si lo perdés, generá uno nuevo (anula el anterior).</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={copyDj} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50">
                          {djCopied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                          {djCopied ? "Copiado" : "Copiar mensaje"}
                        </button>
                        <WhatsappButton phone={card.phone} text={dj.mensaje} label="Enviar por WhatsApp" />
                      </div>
                    </div>
                  )}
                </>
              )}
              <div className="flex flex-wrap items-center gap-2 border-t border-neutral-100 pt-3">
                <button
                  type="button"
                  onClick={() => onConvert(card)}
                  className={cn("rounded-md px-3 py-1.5 text-sm font-medium", card.dj_firmada ? "bg-neutral-900 text-white" : "border border-neutral-200 hover:bg-neutral-50")}
                >
                  Convertir a socio
                </button>
                <span className="text-xs text-neutral-500">Cuando vos lo decidas.</span>
              </div>
            </section>
          )}

          <div className="flex flex-wrap gap-2">
            <WhatsappButton phone={card.phone} text={mensaje} label="Escribirle por WhatsApp" />
            {card.conversation_id && !card.dj_firmada && (
              <button
                type="button"
                onClick={() => setDatosOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2 py-1 text-xs hover:bg-neutral-50"
              >
                <ClipboardList className="size-3.5" aria-hidden /> Ver datos del trámite
              </button>
            )}
            {card.conversation_id && (
              <Link href={`/admin/leads?chat=${card.conversation_id}`} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-2 py-1 text-xs hover:bg-neutral-50">
                <MessageSquare className="size-3.5" aria-hidden /> Ver chat
              </Link>
            )}
            {card.member_id && (
              <Link href={`/admin/socios/${card.member_id}`} className="self-center text-sm underline hover:text-neutral-900">
                Ver ficha de socio
              </Link>
            )}
          </div>

          {datosOpen && card.conversation_id && (
            <DatosTramiteDialog conversationId={card.conversation_id} name={card.name} onClose={() => setDatosOpen(false)} />
          )}

          <details className="rounded-xl border border-neutral-200 p-3 text-sm">
            <summary className="cursor-pointer font-medium">Mensaje con las condiciones</summary>
            <div className="mt-3 space-y-2">
              <pre className="whitespace-pre-wrap rounded-md border border-neutral-200 bg-neutral-50 p-3 font-sans text-sm">{mensaje}</pre>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50">
                  {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  {copied ? "Copiado" : "Copiar"}
                </button>
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50">
                    <MessageCircle className="size-4" aria-hidden /> Abrir en WhatsApp
                  </a>
                )}
              </div>
            </div>
          </details>

          <details className="rounded-xl border border-neutral-200 p-3 text-sm" open={!!card.notes}>
            <summary className="cursor-pointer font-medium">Notas y responsable</summary>
            <div className="mt-3 space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600">Responsable</span>
                <select className={input} value={assigned} disabled={pending} onChange={(e) => changeAssignee(e.target.value)}>
                  <option value="">Sin responsable</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>{a.full_name?.trim() || "Sin nombre"}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600">Notas (se guardan al salir del campo)</span>
                <textarea
                  className={input}
                  rows={3}
                  maxLength={2000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={() => notes.trim() !== (card.notes ?? "").trim() && saveNotes()}
                />
              </label>
            </div>
          </details>
          {status && (
            <p role="status" className="text-sm text-neutral-600">{status}</p>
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
