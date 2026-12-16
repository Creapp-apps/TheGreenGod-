"use client";

import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { HeartPulse, UserMinus, Users } from "lucide-react";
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
}: {
  initialCards: BoardCard[];
  assignees: Assignee[];
  plan: IncorporacionPlan;
}) {
  const router = useRouter();
  const [cards, setCards] = useState(initialCards);
  const [seen, setSeen] = useState(initialCards);
  const [now] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
  const [armarFor, setArmarFor] = useState<BoardCard | null>(null);
  const [canonFor, setCanonFor] = useState<{ card: BoardCard; tipo: "socio" | "paciente" } | null>(null);
  const [fly, setFly] = useState<{ name: string; tipo: "socio" | "paciente" } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  // Tarjeta recién descartada: es la única que sale del tablero con animación (las que se arrastran no).
  const [flushId, setFlushId] = useState<string | null>(null);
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
  const closed = visible.filter((c) => CLOSED_STEPS.includes(c.step));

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
    // punto de agarre dentro de la tarjeta: la copia que flota pivota desde ahí, como colgada de un gancho
    setDragging({ card, grab: p && rect ? { x: p.x - rect.left, y: p.y - rect.top } : { x: 0, y: 0 } });
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const card = (e.active.data.current as { card?: BoardCard } | undefined)?.card;
    const over = e.over?.id as string | undefined;
    if (!card || !over) return;
    if (over.startsWith("zone:")) return dropOnZone(card, over.slice(5) as Zone);
    if (over !== card.step) void move(card, over as OnboardingStep);
  }

  /** Soltar en Socio o Paciente: pasa directo a esa sección, sin preguntas (el canon se registra aparte, cuando se cobre). */
  async function dropOnZone(card: BoardCard, tipo: Zone) {
    setMessage(null);
    if (CLOSED_STEPS.includes(card.step)) return setMessage(moveErrorMessage("paso_cerrado"));
    if (tipo === "baja") {
      // De baja: el trámite no avanzó. La tarjeta sale del tablero con la animación de siempre y queda en «Cerradas».
      const res = await moveCard(card.id, "descartada", "De baja (arrastrada al buzón)");
      if (!res.ok) return setMessage(moveErrorMessage(res.error));
      setFlushId(card.id);
      router.refresh();
      return;
    }
    if (!card.member_id) return setMessage(`Primero armá el legajo de ${card.name}: abrí su ficha y tocá «Armar legajo».`);
    const res = await registrarCanonPagado(card.id, { account_id: "", amount: "", paid_on: "", registrar: false }, tipo);
    if (!res.ok) return setMessage(res.error === "cupo_socios" ? "No hay cupo de socios disponible en tu plan." : (res.error ?? "No pudimos darlo de alta."));
    setFlushId(card.id);
    setFly({ name: card.name, tipo });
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
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} />
          Solo vencidas
        </label>
      </div>

      {message && (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {message}
        </p>
      )}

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
        </div>
        <div className="grid grid-cols-3 gap-3">
          {ZONES.map((z) => (
            <DropZone key={z.tipo} tipo={z.tipo} label={z.label} hint={z.hint} Icon={z.Icon} dragging={!!dragging} />
          ))}
        </div>
        {/* rebote corto al soltar: la tarjeta pasa un poco de largo y se asienta */}
        <DragOverlay dropAnimation={{ duration: 320, easing: "cubic-bezier(0.18, 0.89, 0.32, 1.28)" }}>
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

      <details className="rounded-2xl border border-neutral-200 bg-white">
        <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-neutral-700">
          Cerradas ({closed.length})
        </summary>
        <ul className="divide-y divide-neutral-100 px-4 pb-2 text-sm">
          {closed.length === 0 && <li className="py-3 text-neutral-400">Todavía no hay incorporaciones cerradas.</li>}
          {closed.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2">
              <span>{c.name}</span>
              <span className="text-xs text-neutral-500">{STEP_LABEL[c.step]}</span>
            </li>
          ))}
        </ul>
      </details>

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
      {fly && <FlyChip name={fly.name} tipo={fly.tipo} onEnd={() => setFly(null)} />}
    </div>
  );
}
