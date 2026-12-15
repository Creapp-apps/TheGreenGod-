"use client";

import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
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
  const [canonFor, setCanonFor] = useState<BoardCard | null>(null);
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
    const to = e.over?.id as OnboardingStep | undefined;
    if (card && to && to !== card.step) void move(card, to);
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
          onCanon={(c) => setCanonFor(c)}
          onChanged={() => router.refresh()}
          onDiscarded={(id) => setFlushId(id)}
        />
      )}
      {armarFor && <ConvertDialog leadId={armarFor.lead_id} cardId={armarFor.id} onClose={() => setArmarFor(null)} onDone={() => { setArmarFor(null); router.refresh(); }} />}
      {canonFor && <CanonDialog card={canonFor} altaMonto={plan.alta_monto} onClose={() => setCanonFor(null)} onDone={done} />}
    </div>
  );
}
