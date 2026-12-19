"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { playFlush, unlockAudio } from "@/lib/ui/flush-sound";
import { Check, ChevronDown, Circle, ClipboardList, Copy, FileSignature, Loader2, MessageCircle, MessageSquare, Trash2, X } from "lucide-react";
import { DatosTramiteDialog } from "@/components/admin/datos-tramite-dialog";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { mensajePedirDocumentos } from "@/lib/whatsapp/mensajes";
import { WhatsappPlantillasButton } from "@/components/admin/whatsapp-plantillas";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { VerifyDialog, type VerifyItem } from "@/components/admin/turnos/verify-request-card";
import { assignCard, generateDeclaracionJurada, getCardTurno, getCardTwin, mergeCardIntoTwin, moveCard, updateNotes, type BoardCard, type CardTwin, type DjLinkResult } from "@/app/admin/incorporacion/actions";
import { moveErrorMessage } from "@/lib/incorporacion/messages";
import { isPlanConfigured, renderMensaje, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import { BOARD_STEPS, type OnboardingStep } from "@/lib/incorporacion/steps";
import { whatsappUrl } from "@/lib/incorporacion/whatsapp";
import { cn } from "@/lib/utils";
import { STEP_LABEL, daysIn } from "@/components/admin/incorporacion/card";
import { LegajoSection } from "@/components/admin/incorporacion/legajo-section";
import { AlertModal } from "@/components/admin/ui/alert-modal";
import { RequestData } from "@/components/admin/incorporacion/request-data";
import { DjHistorial, DjResumen, RevealLink, RevokeButton } from "@/components/admin/incorporacion/dj-estado-ui";

type Tab = "tramite" | "datos" | "docs" | "notas";
const TAB_LABEL: Record<Tab, string> = { tramite: "Trámite", datos: "Datos", docs: "Documentos", notas: "Notas" };

const TAB_ORDER: Tab[] = ["tramite", "datos", "docs", "notas"];
const TIMELINE: OnboardingStep[] = [...BOARD_STEPS, "activa"];

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

/** Ficha de una persona en incorporación: dónde está, qué decirle, a quién le toca y el cobro del alta. */
export function DetailDrawer({
  card,
  plan,
  assignees,
  onClose,
  onArmarLegajo,
  onCanon,
  onChanged,
  onDiscarded,
}: {
  card: BoardCard;
  plan: IncorporacionPlan;
  assignees: { id: string; full_name: string | null }[];
  onClose: () => void;
  onArmarLegajo: (card: BoardCard) => void;
  onCanon: (card: BoardCard) => void;
  onChanged: () => void;
  /** Se avisa al tablero antes de cerrar, para que la tarjeta salga con animación. */
  onDiscarded?: (id: string) => void;
}) {
  const [notes, setNotes] = useState(card.notes ?? "");
  const [assigned, setAssigned] = useState(card.assigned_to ?? "");
  const [copied, setCopied] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [datosOpen, setDatosOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("tramite");
  const [dir, setDir] = useState(1);
  // Alto del contenido de la pestaña: el contenedor lo sigue con un resorte, así el panel no pega saltos al cambiar de sección.
  const [panelH, setPanelH] = useState<number | null>(null);
  const measure = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = measure.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setPanelH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const goTab = (t: Tab) => {
    setDir(TAB_ORDER.indexOf(t) >= TAB_ORDER.indexOf(tab) ? 1 : -1);
    setTab(t);
  };
  const reduce = useReducedMotion();
  const [dj, setDj] = useState<Extract<DjLinkResult, { ok: true }> | null>(null);
  const [djError, setDjError] = useState<{ message: string; items?: string[]; tone: "warning" | "error" } | null>(null);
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
  // Turno que pidió la persona: se abre el mismo panel de verificación de la agenda (comprobante, datos y ficha) sin salir de la tarjeta.
  const [turnoItem, setTurnoItem] = useState<VerifyItem | null>(null);
  function openTurno() {
    setStatus(null);
    start(async () => {
      const t = await getCardTurno(card.id).catch(() => null);
      if (!t) return setStatus("No pudimos abrir el turno. Probá de nuevo.");
      setTurnoItem({ appointment: t.appointment, patient: t.patient, whenLabel: t.whenLabel, code: t.code, href: `/admin/turnos` });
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
          ? { message: "Faltan estos datos para armar la declaración jurada. Cargalos en la solicitud y probá de nuevo.", items: res.faltan, tone: "warning" }
          : res.error === "dj_no_disponible"
            ? { message: "Falta cargar razón social y CUIT de la ONG en Ajustes.", tone: "warning" }
            : res.error === "demasiados_links"
              ? { message: "Generaste demasiados enlaces en la última hora. Probá más tarde.", tone: "warning" }
              : { message: "No pudimos generar el enlace.", tone: "error" },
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
      setDjError({ message: "No pudimos copiar. Usá «Enviar por WhatsApp».", tone: "error" });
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
      // «Cisterna»: la ficha se va girando hacia abajo con su sonido; recién después se cierra el panel y la tarjeta sale del tablero.
      setFlushing(true);
      playFlush();
      await new Promise((r) => setTimeout(r, reduce ? 300 : 800));
      onDiscarded?.(card.id);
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
  const docs = card.request?.docs ?? null;
  const docsOk = docs ? docs.filter((d) => d.ok).length : 0;
  // La solicitud de asociación no se pide como archivo: se firma online (botón «Generarla online» en Documentos).
  const missingDocs = docs ? docs.filter((d) => !d.ok && d.kind !== "solicitud_alta").map((d) => d.label) : [];
  const docsMsg = mensajePedirDocumentos(firstName, missingDocs);
  const confirmed = card.legajo?.confirmedAt ?? null;
  const sent = card.legajo?.sentAt ?? null;
  const dayIn = open ? ` · hace ${daysIn(card, now)} d en ${STEP_LABEL[card.step].toLowerCase()}` : "";

  // Lo único que hay que hacer ahora, según en qué punto está el trámite.
  let next: { title: string; hint?: string; action?: ReactNode } | null = null;
  const primary = "inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60";
  if (open) {
    if (card.turno?.status === "pendiente_pago" && !card.member_id) {
      next = {
        title: "Verificá el pago de la reserva",
        hint: "La persona reservó su consulta. Mirá el comprobante, chequeá tu billetera y confirmá el turno.",
        action: (
          <button type="button" disabled={pending} onClick={openTurno} className={primary}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
            Revisar y confirmar turno
          </button>
        ),
      };
    } else if (card.member_id) {
      next = confirmed
        ? { title: "Legajo confirmado: falta cobrar el canon", hint: "Al registrar el pago pasa a ser socio.", action: <button type="button" onClick={() => onCanon(card)} className={primary}>Registrar canon pagado</button> }
        : sent
          ? { title: "Esperando que la persona confirme su legajo", hint: "Cuando confirme, marcalo abajo y registrá el canon." }
          : { title: "Revisá el legajo y envíaselo", hint: "Completá lo que falte y mandáselo para que lo verifique." };
    } else if (!card.dj_firmada) {
      next = card.conversation_id
        ? {
            title: card.dj_link.estado === "vigente" ? "Esperando que firme la declaración jurada" : "Falta la declaración jurada",
            hint: card.dj_link.estado === "vigente" ? "El enlace está vigente. Si no le llegó, generá uno nuevo." : "Generá el enlace de firma y mandáselo por WhatsApp.",
            action: (
              <button type="button" disabled={pending} onClick={generateDj} className={primary}>
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileSignature className="size-4" aria-hidden />}
                {card.dj_link.estado === "sin_generar" ? "Generar declaración jurada" : "Generar uno nuevo"}
              </button>
            ),
          }
        : { title: "Falta la declaración jurada", hint: "Sin chat asociado: no se puede generar el enlace." };
    } else if (missingDocs.length > 0) {
      next = { title: `Faltan ${missingDocs.length} ${missingDocs.length === 1 ? "documento" : "documentos"}`, hint: missingDocs.join(" · "), action: <WhatsappButton phone={card.phone} text={docsMsg} label="Pedirlos por WhatsApp" /> };
    } else {
      next = { title: "Todo listo para armar el legajo", hint: "La declaración jurada y los documentos están completos.", action: <button type="button" onClick={() => onArmarLegajo(card)} className={primary}>Armar legajo</button> };
    }
  }

  const checks: { key: string; label: string; value: string; ok: boolean; to?: Tab }[] = [
    ...(card.turno
      ? [{ key: "turno", label: "Turno de consulta", value: card.turno.status === "confirmado" ? "Confirmado" : "Por verificar", ok: card.turno.status === "confirmado" }]
      : []),
    { key: "dj", label: "Declaración jurada", value: card.dj_firmada ? "Firmada" : "Pendiente", ok: card.dj_firmada },
    ...(card.datos_total > 0 ? [{ key: "datos", label: "Datos del trámite", value: `${card.datos_completos}/${card.datos_total}`, ok: card.datos_completos >= card.datos_total, to: "datos" as Tab }] : []),
    ...(docs ? [{ key: "docs", label: "Documentos", value: `${docsOk}/${docs.length}`, ok: docsOk === docs.length, to: "docs" as Tab }] : []),
    { key: "legajo", label: "Legajo", value: card.legajo ? `${card.legajo.done}/${card.legajo.total}` : "Sin armar", ok: !!card.legajo && card.legajo.done >= card.legajo.total },
  ];

  const tabs: Tab[] = ["tramite", "datos", "docs", "notas"];

  return (
    <>
    <AlertModal open={!!djError} onClose={() => setDjError(null)} message={djError?.message ?? ""} items={djError?.items} tone={djError?.tone} />
    <AnimatedModal onClose={onClose} label={`Incorporación de ${card.name}`} maxWidth="max-w-2xl">
      {(close) => (
        <motion.div
          className="flex min-h-full origin-center flex-col"
          animate={flushing ? { opacity: 0, scale: 0.55, rotate: reduce ? 0 : -14, y: reduce ? 0 : 140 } : { opacity: 1, scale: 1, rotate: 0, y: 0 }}
          transition={flushing ? { duration: 0.75, ease: [0.55, 0, 0.9, 0.4] } : { duration: 0 }}
        >
          {/* Encabezado fijo: quién es y en qué paso está. */}
          <header className="sticky top-0 z-20 space-y-3 border-b border-neutral-100 bg-white/95 px-6 pt-5 pb-3 backdrop-blur">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-xl font-semibold">{card.name}</h2>
                <p className="mt-0.5 text-sm text-neutral-600">
                  {card.phone ? <a href={`tel:${card.phone}`} className="hover:underline">{card.phone}</a> : "Sin teléfono"}
                  {" · "}
                  {card.channel === "whatsapp" ? "WhatsApp" : card.channel === "instagram" ? `Instagram${card.handle ? ` ${card.handle}` : ""}` : "Sin chat"}
                  {dayIn}
                </p>
              </div>
              <button type="button" onClick={() => close()} aria-label="Cerrar" className="rounded-md p-1.5 hover:bg-neutral-100">
                <X className="size-4" />
              </button>
            </div>
            <ol className="flex items-center gap-1.5 text-[11px]" aria-label="Pasos de la incorporación">
              {TIMELINE.map((s2, i) => {
                const done = card.step !== "descartada" && i < current;
                const here = i === current;
                return (
                  <li key={s2} className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className={cn("h-1.5 rounded-full", done ? "bg-emerald-600" : here ? "bg-neutral-900" : "bg-neutral-200")} />
                    <span className={cn("truncate whitespace-nowrap", here ? "font-medium text-neutral-900" : "text-neutral-400")}>{STEP_LABEL[s2]}</span>
                  </li>
                );
              })}
            </ol>
          </header>

          <div className="flex-1 space-y-5 px-6 py-5">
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

            {next && (
              <section aria-label="Qué hay que hacer ahora" className="space-y-3 rounded-2xl border border-neutral-900/10 bg-neutral-50 p-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Qué hay que hacer ahora</p>
                  <p className="mt-1 text-base font-semibold">{next.title}</p>
                  {next.hint && <p className="mt-0.5 text-sm text-neutral-600">{next.hint}</p>}
                </div>
                {next.action && <div className="flex flex-wrap items-center gap-2">{next.action}</div>}
              </section>
            )}

            <div role="tablist" aria-label="Secciones de la ficha" className="flex gap-1 border-b border-neutral-200">
              {tabs.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  id={`tab-${t}`}
                  aria-selected={tab === t}
                  aria-controls={`panel-${t}`}
                  onClick={() => goTab(t)}
                  className={cn("relative px-3 py-2 text-sm font-medium transition-colors", tab === t ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800")}
                >
                  {TAB_LABEL[t]}
                  {t === "docs" && docs && <span className="ml-1.5 rounded-full bg-neutral-100 px-1.5 text-[11px] text-neutral-600">{docsOk}/{docs.length}</span>}
                  {tab === t && <motion.span layoutId="drawer-tab" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-neutral-900" />}
                </button>
              ))}
            </div>

            <motion.div
              className="-mx-1 overflow-hidden px-1"
              initial={false}
              animate={{ height: panelH ?? "auto" }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 240, damping: 30 }}
            >
            <div ref={measure}>
            <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={tab}
              custom={dir}
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              variants={{
                enter: (d: number) => ({ opacity: 0, x: reduce ? 0 : d * 28 }),
                center: { opacity: 1, x: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } },
                exit: (d: number) => ({ opacity: 0, x: reduce ? 0 : d * -20, transition: { duration: 0.16, ease: "easeIn" } }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              className="space-y-5"
            >
              {tab === "tramite" && (
                <>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {checks.map((c) => {
                      const Tag = c.to ? "button" : "div";
                      return (
                        <li key={c.key}>
                          <Tag {...(c.to ? { type: "button" as const, onClick: () => goTab(c.to!) } : {})} className={cn("flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm", c.ok ? "border-emerald-200 bg-emerald-50" : "border-neutral-200 bg-white", c.to && "hover:border-neutral-400")}>
                            {c.ok ? <Check className="size-4 shrink-0 text-emerald-700" aria-hidden /> : <Circle className="size-4 shrink-0 text-amber-600" aria-hidden />}
                            <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
                            <span className={cn("text-xs", c.ok ? "text-emerald-800" : "text-neutral-500")}>{c.value}</span>
                          </Tag>
                        </li>
                      );
                    })}
                  </ul>

                  {open && !card.member_id && (card.dj_firmada || card.dj_link.estado !== "sin_generar" || dj) && (
                    <section className="space-y-3 rounded-xl border border-neutral-200 p-4 text-sm" aria-label="Declaración jurada">
                      {card.dj_firmada ? (
                        <div className="space-y-1.5">
                          <p className="font-medium text-emerald-700">✓ Declaración jurada firmada. Lista para darse de alta.</p>
                          <DjResumen link={card.dj_link} />
                          <DjHistorial link={card.dj_link} />
                        </div>
                      ) : (
                        <>
                          {card.dj_link.estado !== "sin_generar" && (
                            <div className="space-y-2">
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
                          {card.datos_total > 0 && faltan.length > 0 && <p className="text-xs text-amber-700">Falta cargar: {faltan.join(", ")}</p>}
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
                    </section>
                  )}

                  {open && <LegajoSection card={card} onArmar={() => onArmarLegajo(card)} onCanon={() => onCanon(card)} onChanged={onChanged} />}
                  {card.member_id && (
                    <Link href={`/admin/socios/${card.member_id}`} className="inline-block text-sm underline hover:text-neutral-900">Ver ficha de socio</Link>
                  )}
                </>
              )}

              {tab === "datos" && (
                <>
                  <RequestData key={card.id} cardId={card.id} initial={card.request} part="datos" />
                  {card.conversation_id && !card.dj_firmada && (
                    <button type="button" onClick={() => setDatosOpen(true)} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50">
                      <ClipboardList className="size-4" aria-hidden /> Ver datos que cargó en el chat
                    </button>
                  )}
                </>
              )}

              {tab === "docs" && <RequestData key={card.id} cardId={card.id} initial={card.request} part="docs" onUploaded={onChanged} phone={card.phone} />}

              {tab === "notas" && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-medium text-neutral-600">Responsable</span>
                      <select className={input} value={assigned} disabled={pending} onChange={(e) => changeAssignee(e.target.value)}>
                        <option value="">Sin responsable</option>
                        {assignees.map((a) => (
                          <option key={a.id} value={a.id}>{a.full_name?.trim() || "Sin nombre"}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1 sm:col-span-2">
                      <span className="text-xs font-medium text-neutral-600">Notas (se guardan al salir del campo)</span>
                      <textarea className={input} rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes.trim() !== (card.notes ?? "").trim() && saveNotes()} />
                    </label>
                  </div>
                  <details className="rounded-xl border border-neutral-200 p-3 text-sm">
                    <summary className="flex cursor-pointer items-center justify-between font-medium">Mensaje con las condiciones <ChevronDown className="size-4 text-neutral-400" aria-hidden /></summary>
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
                </>
              )}
            </motion.div>
            </AnimatePresence>
            </div>
            </motion.div>

            {status && <p role="status" className="text-sm text-neutral-600">{status}</p>}

            {/* En el body: el panel lateral usa transform y encerraría este diálogo «fixed» dentro de sí mismo. */}
            {turnoItem && createPortal(<VerifyDialog item={turnoItem} onClose={() => { setTurnoItem(null); onChanged(); }} />, document.body)}
            {datosOpen && card.conversation_id && <DatosTramiteDialog conversationId={card.conversation_id} name={card.name} onClose={() => setDatosOpen(false)} />}
          </div>

          {/* Pie fijo: contacto y salida, siempre a mano. */}
          <footer className="sticky bottom-0 z-20 space-y-3 border-t border-neutral-100 bg-white/95 px-6 py-3 backdrop-blur">
            {open && discarding && (
              <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3">
                <p className="text-sm text-neutral-700">
                  La tarjeta pasa a «Cerradas».
                  {card.member_id ? " El socio queda como está: si no va a continuar, marcalo como inactivo desde su ficha." : ""}
                </p>
                <input className={input} placeholder="Motivo (opcional)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="flex gap-2">
                  <button type="button" disabled={pending} onClick={() => { unlockAudio(); discard(close); }} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">{pending && <Loader2 className="size-4 animate-spin" aria-hidden />}Descartar</button>
                  <button type="button" onClick={() => setDiscarding(false)} className="rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm">Cancelar</button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <WhatsappPlantillasButton phone={card.phone} nombre={card.name} sugerido={{ titulo: "Mensaje sugerido de incorporación", texto: mensaje }} label="Escribirle por WhatsApp" />
              {card.conversation_id && (
                <Link href={`/admin/leads?chat=${card.conversation_id}`} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50">
                  <MessageSquare className="size-4" aria-hidden /> Ver chat
                </Link>
              )}
              {open && !discarding && (
                <button type="button" onClick={() => setDiscarding(true)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 active:scale-[.98]">
                  <Trash2 className="size-4" aria-hidden /> No avanza: descartar
                </button>
              )}
            </div>
          </footer>
        </motion.div>
      )}
    </AnimatedModal>
    </>
  );
}
