"use client";

import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CenterModal } from "@/components/admin/ui/center-modal";
import { AlertTriangle, CheckCircle2, HeartPulse, Loader2, UserMinus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import { BOARD_STEPS, CLOSED_STEPS, canMove, nextStep, type OnboardingStep } from "@/lib/incorporacion/steps";
import { moveErrorMessage } from "@/lib/incorporacion/messages";
import { moveCard, type BoardCard } from "@/app/admin/incorporacion/actions";
import { registrarCanonPagado } from "@/app/admin/incorporacion/legajo-actions";
import { ConvertDialog } from "@/components/admin/socios/convert-dialog";
import { CanonDialog } from "@/components/admin/incorporacion/canon-dialog";
import { Card, STEP_LABEL } from "@/components/admin/incorporacion/card";
import { DetailDrawer } from "@/components/admin/incorporacion/detail-drawer";
import { DragGhost, type Grab } from "@/components/admin/incorporacion/drag-ghost";
import type { IncorporacionPlan } from "@/lib/incorporacion/plan";
import { Checkbox } from "@/components/admin/ui/checkbox";

type Assignee = { id: string; full_name: string | null };

// Se suelta donde está el puntero; si cae en un hueco entre columnas, gana la columna que más se superpone.
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : rectIntersection(args);
};

// Puntero (mouse o dedo) del evento que inició el arrastre.
function pointOf(ev: Event): { x: number; y: number } | null {
  const t = (ev as TouchEvent).touches?.[0];
  if (t) return { x: t.clientX, y: t.clientY };
  const m = ev as MouseEvent;
  return typeof m.clientX === "number" ? { x: m.clientX, y: m.clientY } : null;
}

const noopSubscribe = () => () => {};

type Zone = "socio" | "paciente" | "baja";
const ZONES: { tipo: Zone; label: string; hint: string; href: string | null; Icon: typeof Users }[] = [
  { tipo: "socio", label: "Socio", hint: "Soltá la tarjeta para darlo de alta como socio", href: "/admin/socios", Icon: Users },
  { tipo: "paciente", label: "Paciente", hint: "Soltá la tarjeta para darlo de alta como paciente vinculado", href: "/admin/pacientes", Icon: HeartPulse },
  { tipo: "baja", label: "De baja", hint: "Soltá la tarjeta si su trámite no avanzó", href: null, Icon: UserMinus },
];

/** Buzón de cierre, del tamaño de una tarjeta: la tarjeta se suelta por la ranura y la persona viaja a su sección (Socios, Pacientes) o queda de baja. */
function DropZone({ tipo, label, hint, Icon, dragging }: { tipo: Zone; label: string; hint: string; Icon: typeof Users; dragging: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `zone:${tipo}` });
  const baja = tipo === "baja";
  return (
    <section
      ref={setNodeRef}
      data-zone={tipo}
      aria-label={`Zona ${label}`}
      title={hint}
      className={cn(
        "relative flex min-h-24 min-w-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 border-dashed px-2 pt-4 pb-2 text-center transition-[background-color,border-color,box-shadow,transform] duration-300 ease-[cubic-bezier(.22,1,.36,1)]",
        isOver
          ? cn("scale-[1.03] shadow-lg", baja ? "border-red-400 bg-red-50 shadow-red-200/60" : "border-emerald-500 bg-emerald-50 shadow-emerald-200/60")
          : dragging
            ? baja ? "border-red-200 bg-red-50/40" : "border-emerald-300 bg-emerald-50/40"
            : "border-neutral-300 bg-neutral-50",
      )}
    >
      {/* ranura del buzón: se abre cuando la tarjeta está encima */}
      <span aria-hidden className={cn("absolute inset-x-5 top-2 h-1 rounded-full bg-neutral-800 transition-[inset,height,background-color] duration-300", isOver && (baja ? "inset-x-2 h-1.5 bg-red-600" : "inset-x-2 h-1.5 bg-emerald-700"))} />
      <Icon className={cn("size-5 transition-transform duration-300", isOver ? cn("-translate-y-0.5 scale-110", baja ? "text-red-600" : "text-emerald-700") : "text-neutral-500")} aria-hidden />
      <h2 className="text-sm font-semibold text-neutral-800">{label}</h2>
      <p className="hidden text-[11px] leading-tight text-neutral-500 sm:block">{isOver ? "¡Soltala!" : "Arrastrá la tarjeta acá"}</p>
    </section>
  );
}

/** Aviso central al soltar una tarjeta en un buzón: en curso (con rueda), listo (tilde) o error. Se desliza desde abajo y no tapa los clics. */
function ZoneToast({ toast }: { toast: { kind: "working" | "done" | "error"; tipo: Zone; text: string } | null }) {
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!isClient) return null;
  const tone = toast?.kind === "error" ? "bg-red-600" : toast?.tipo === "baja" ? "bg-neutral-800" : "bg-emerald-700";
  return createPortal(
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.kind}
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-0 z-[125] flex items-center justify-center p-4"
        >
          <motion.div
            className={cn("flex max-w-sm items-center gap-3 rounded-2xl px-5 py-4 text-white shadow-2xl", tone)}
            initial={{ opacity: 0, y: 48, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
          >
            {toast.kind === "working" ? (
              <Loader2 className="size-6 shrink-0 animate-spin" aria-hidden />
            ) : toast.kind === "done" ? (
              <motion.span initial={{ scale: 0 }} animate={{ scale: [0, 1.3, 1] }} transition={{ duration: 0.45 }}>
                <CheckCircle2 className="size-6 shrink-0" aria-hidden />
              </motion.span>
            ) : (
              <AlertTriangle className="size-6 shrink-0" aria-hidden />
            )}
            <span className="text-sm font-semibold">{toast.text}</span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Animación de viaje: un chip con el nombre sale de la zona y vuela hasta la sección del menú donde la persona quedó. */
function FlyChip({ name, tipo, onEnd }: { name: string; tipo: "socio" | "paciente"; onEnd: () => void }) {
  const from = typeof document !== "undefined" ? document.querySelector(`[data-zone="${tipo}"]`)?.getBoundingClientRect() : undefined;
  const to = typeof document !== "undefined" ? document.querySelector(`[data-nav-href="${ZONES.find((z) => z.tipo === tipo)?.href}"]`)?.getBoundingClientRect() : undefined;
  if (!from || !to || to.width === 0 || typeof document === "undefined") {
    queueMicrotask(onEnd);
    return null;
  }
  const sx = from.left + from.width / 2;
  const sy = from.top + from.height / 2;
  const dx = to.left + to.width / 2 - sx;
  const dy = to.top + to.height / 2 - sy;
  return createPortal(
    <motion.div
      aria-hidden
      className="pointer-events-none fixed z-[130] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xl shadow-emerald-900/30"
      style={{ left: sx, top: sy }}
      initial={{ opacity: 0, scale: 0.6, x: 0, y: 0 }}
      animate={{ opacity: [0, 1, 1, 0], scale: [0.6, 1.15, 0.9, 0.25], x: [0, 0, dx * 0.55, dx], y: [0, -50, dy * 0.45 - 30, dy] }}
      transition={{ duration: 1.1, ease: "easeInOut", times: [0, 0.22, 0.7, 1] }}
      onAnimationComplete={() => {
        // la sección del menú «recibe» a la persona con un pulso
        document.querySelector(`[data-nav-href="${ZONES.find((z) => z.tipo === tipo)?.href}"]`)?.animate([{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 550, easing: "cubic-bezier(.34,1.56,.64,1)" });
        onEnd();
      }}
    >
      {name}
    </motion.div>,
    document.body,
  );
}

function Column({ step, count, children }: { step: OnboardingStep; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: step });
  return (
    <section
      ref={setNodeRef}
      aria-label={STEP_LABEL[step]}
      className={cn(
        "flex min-h-40 w-72 shrink-0 flex-col gap-2 rounded-2xl bg-neutral-100/70 p-2 ring-2 ring-transparent transition-[background-color,box-shadow] duration-200 md:w-auto md:shrink",
        isOver && "bg-emerald-50 ring-emerald-300/70",
      )}
    >
      <h2 className="flex items-center justify-between px-2 pt-1 text-sm font-semibold text-neutral-700">
        {STEP_LABEL[step]}
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-neutral-500">{count}</span>
      </h2>
      {children}
    </section>
  );
}

export function Board({
  initialCards,
  assignees,
  plan,
  initialOpenId = null,
}: {
  initialCards: BoardCard[];
  assignees: Assignee[];
  plan: IncorporacionPlan;
  /** Ficha que se abre al entrar (p. ej. recién cargada desde «Nuevo socio»). */
  initialOpenId?: string | null;
}) {
  const router = useRouter();
  const [cards, setCards] = useState(initialCards);
  const [seen, setSeen] = useState(initialCards);
  const [now] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
  const [warnCardId, setWarnCardId] = useState<string | null>(null);
  // El texto se conserva mientras el aviso se cierra, para que no quede vacío durante la salida.
  const [shownMessage, setShownMessage] = useState("");
  if (message && message !== shownMessage) setShownMessage(message);
  const [armarFor, setArmarFor] = useState<BoardCard | null>(null);
  const [canonFor, setCanonFor] = useState<{ card: BoardCard; tipo: "socio" | "paciente" } | null>(null);
  const [fly, setFly] = useState<{ name: string; tipo: "socio" | "paciente" } | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpenId);
  // Tarjeta recién descartada: es la única que sale del tablero con animación (las que se arrastran no).
  const [flushId, setFlushId] = useState<string | null>(null);
  // Aviso central de lo que pasa al soltar en un buzón (el servidor tarda unos segundos: la persona tiene que ver que está en curso).
  const [zoneToast, setZoneToast] = useState<{ kind: "working" | "done" | "error"; tipo: Zone; text: string } | null>(null);
  const [zoneDrop, setZoneDrop] = useState(false);
  const [who, setWho] = useState("");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [dragging, setDragging] = useState<{ card: BoardCard; grab: Grab } | null>(null);
  // Mouse: se agarra al mover 6 px (un clic sigue abriendo la ficha). Táctil: mantener apretado un instante, así el scroll sigue andando.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  // el servidor mandó datos nuevos (router.refresh): se descarta lo optimista
  if (seen !== initialCards) {
    setSeen(initialCards);
    setCards(initialCards);
  }

  const names = useMemo(() => new Map(assignees.map((a) => [a.id, a.full_name?.trim() || "Sin nombre"])), [assignees]);
  const visible = cards.filter(
    (c) => (!onlyOverdue || c.overdue) && (who === "" || (who === "none" ? c.assigned_to === null : c.assigned_to === who)),
  );
  const inStep = (s: OnboardingStep) => visible.filter((c) => c.step === s);

  /** Mueve la tarjeta a `to` (se ve al instante; si el servidor lo rechaza, vuelve atrás). */
  async function move(card: BoardCard, to: OnboardingStep) {
    setMessage(null);
    const verdict = canMove(card.step, to);
    if (!verdict.ok) {
      setMessage(moveErrorMessage(verdict.reason));
      return;
    }
    const moved = { ...card, step: to, step_changed_at: new Date().toISOString(), overdue: false };
    setCards((cs) => cs.map((c) => (c.id === card.id ? moved : c)));
    const res = await moveCard(card.id, to);
    if (!res.ok) {
      setCards((cs) => cs.map((c) => (c.id === card.id ? card : c)));
      setMessage(moveErrorMessage(res.error));
      if (res.error === "cambio_concurrente" || res.error === "no_encontrada") router.refresh();
      return;
    }
    router.refresh();
  }

  function advance(card: BoardCard) {
    const to = nextStep(card.step);
    if (to) void move(card, to);
  }

  function onDragStart(e: DragStartEvent) {
    const card = (e.active.data.current as { card?: BoardCard } | undefined)?.card;
    const rect = e.active.rect.current.initial;
    const p = pointOf(e.activatorEvent);
    if (!card) return;
    setZoneDrop(false);
    // punto de agarre dentro de la tarjeta: la copia que flota pivota desde ahí, como colgada de un gancho
    setDragging({ card, grab: p && rect ? { x: p.x - rect.left, y: p.y - rect.top } : { x: 0, y: 0 } });
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const card = (e.active.data.current as { card?: BoardCard } | undefined)?.card;
    const over = e.over?.id as string | undefined;
    if (!card || !over) return;
    if (over.startsWith("zone:")) {
      setZoneDrop(true); // la tarjeta se queda en el buzón: no vuelve a su columna mientras el servidor responde
      return dropOnZone(card, over.slice(5) as Zone);
    }
    if (over !== card.step) void move(card, over as OnboardingStep);
  }

  /** Soltar en un buzón: la tarjeta sale de la columna al instante y un aviso central muestra el avance; si el servidor lo rechaza, vuelve. */
  async function dropOnZone(card: BoardCard, tipo: Zone) {
    setMessage(null);
    if (CLOSED_STEPS.includes(card.step)) return setMessage(moveErrorMessage("paso_cerrado"));
    if (tipo !== "baja" && !card.member_id) {
      setZoneDrop(false);
      setWarnCardId(card.id);
      return setMessage(`Primero armá el legajo de ${card.name}: abrí su ficha y tocá «Armar legajo». Sin legajo no se lo puede dar de alta.`);
    }
    const first = card.name.split(" ")[0];
    const working = tipo === "baja" ? `Pasando a ${first} a «De baja»…` : `Dando de alta a ${first} como ${tipo}…`;
    setZoneToast({ kind: "working", tipo, text: working });
    setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, step: tipo === "baja" ? "descartada" : "activa" } : c)));
    const restore = (text: string) => {
      setCards((cs) => cs.map((c) => (c.id === card.id ? card : c)));
      setZoneDrop(false);
      setZoneToast({ kind: "error", tipo, text });
      setTimeout(() => setZoneToast(null), 3200);
    };
    if (tipo === "baja") {
      // De baja: el trámite no avanzó; queda cerrada.
      const res = await moveCard(card.id, "descartada", "De baja (arrastrada al buzón)");
      if (!res.ok) return restore(moveErrorMessage(res.error));
      setZoneToast({ kind: "done", tipo, text: `${first} quedó «De baja»` });
    } else {
      const res = await registrarCanonPagado(card.id, { account_id: "", amount: "", paid_on: "", registrar: false }, tipo);
      if (!res.ok) return restore(res.error === "cupo_socios" ? "No hay cupo de socios disponible en tu plan." : (res.error ?? "No pudimos darlo de alta."));
      setZoneToast({ kind: "done", tipo, text: `${first} ya es ${tipo}` });
      setFly({ name: card.name, tipo });
    }
    setTimeout(() => setZoneToast(null), 1700);
    router.refresh();
  }

  function done() {
    setArmarFor(null);
    setCanonFor(null);
    setOpenId(null);
    router.refresh();
  }

  const open = openId ? (cards.find((c) => c.id === openId) ?? null) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-neutral-500">Responsable</span>
          <select
            value={who}
            onChange={(e) => setWho(e.target.value)}
            className="rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm"
          >
            <option value="">Todos</option>
            <option value="none">Sin responsable</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>
                {names.get(a.id)}
              </option>
            ))}
          </select>
        </label>
        <Checkbox checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} label="Solo vencidas" />
      </div>

      {/* Aviso bloqueante: el motivo por el que no se pudo mover la tarjeta tiene que verse y leerse, no pasar desapercibido. */}
      <CenterModal open={!!message} label="Atención" maxWidth="max-w-sm" onClose={() => { setMessage(null); setWarnCardId(null); }}>
        <div className="space-y-4 text-center">
          <motion.span
            className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-700 ring-8 ring-amber-50"
            initial={{ scale: 0.6, rotate: -12 }}
            animate={{ scale: [0.6, 1.15, 1], rotate: [-12, 8, 0] }}
            transition={{ duration: 0.55, delay: 0.15 }}
          >
            <AlertTriangle className="size-7" aria-hidden />
          </motion.span>
          <h2 className="text-lg font-semibold text-neutral-900">Todavía no se puede</h2>
          <p className="text-sm text-neutral-700">{shownMessage}</p>
          <div className="flex justify-center gap-2 pt-1">
            {warnCardId && (
              <button
                type="button"
                onClick={() => { setOpenId(warnCardId); setMessage(null); setWarnCardId(null); }}
                className="rounded-md bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Abrir ficha
              </button>
            )}
            <button
              type="button"
              onClick={() => { setMessage(null); setWarnCardId(null); }}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100"
            >
              Entendido
            </button>
          </div>
        </div>
      </CenterModal>

      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
          {BOARD_STEPS.map((step) => {
            const list = inStep(step);
            return (
              <Column key={step} step={step} count={list.length}>
                {list.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-neutral-400">Nadie en este paso.</p>
                ) : (
                  <AnimatePresence initial={false}>
                    {list.map((c) => (
                      <motion.div
                        key={c.id}
                        className={flushId === c.id ? "overflow-hidden" : undefined}
                        exit={flushId === c.id ? { opacity: 0, x: 140, scale: 0.92, height: 0, transition: { opacity: { duration: 0.45 }, x: { duration: 0.5, ease: [0.55, 0, 0.9, 0.4] }, scale: { duration: 0.5 }, height: { duration: 0.35, delay: 0.3 } } } : { opacity: 0, transition: { duration: 0 } }}
                      >
                        <Card
                          card={c}
                          now={now}
                          assigneeName={c.assigned_to ? (names.get(c.assigned_to) ?? null) : null}
                          onAdvance={advance}
                          onOpen={(c) => setOpenId(c.id)}
                        />
                      </motion.div>
                    ))}
                  </AnimatePresence>
                )}
              </Column>
            );
          })}
          {/* Buzones apilados en el espacio libre de la derecha: se tira la tarjeta en el que corresponde. */}
          <div className="flex min-w-[60%] flex-col gap-3 md:min-w-0 md:self-start md:max-w-xs">
            {ZONES.map((z) => (
              <DropZone key={z.tipo} tipo={z.tipo} label={z.label} hint={z.hint} Icon={z.Icon} dragging={!!dragging} />
            ))}
          </div>
        </div>
        {/* rebote corto al soltar: la tarjeta pasa un poco de largo y se asienta */}
        <DragOverlay dropAnimation={zoneDrop ? null : { duration: 320, easing: "cubic-bezier(0.18, 0.89, 0.32, 1.28)" }}>
          {dragging ? (
            <DragGhost
              card={dragging.card}
              now={now}
              assigneeName={dragging.card.assigned_to ? (names.get(dragging.card.assigned_to) ?? null) : null}
              grab={dragging.grab}
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      {open && !armarFor && !canonFor && (
        <DetailDrawer
          key={open.id}
          card={open}
          plan={plan}
          assignees={assignees}
          onClose={() => setOpenId(null)}
          onArmarLegajo={(c) => setArmarFor(c)}
          onCanon={(c) => setCanonFor({ card: c, tipo: "socio" })}
          onChanged={() => router.refresh()}
          onDiscarded={(id) => setFlushId(id)}
        />
      )}
      {armarFor && <ConvertDialog leadId={armarFor.lead_id} cardId={armarFor.id} onClose={() => setArmarFor(null)} onDone={() => { setArmarFor(null); router.refresh(); }} />}
      {canonFor && (
        <CanonDialog
          card={canonFor.card}
          tipo={canonFor.tipo}
          altaMonto={plan.alta_monto}
          onClose={() => setCanonFor(null)}
          onDone={() => {
            setFly({ name: canonFor.card.name, tipo: canonFor.tipo });
            done();
          }}
        />
      )}
      <ZoneToast toast={zoneToast} />
      {fly && <FlyChip name={fly.name} tipo={fly.tipo} onEnd={() => setFly(null)} />}
    </div>
  );
}
