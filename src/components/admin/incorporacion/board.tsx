"use client";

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
import { BOARD_STEPS, CLOSED_STEPS, canMove, nextStep, pathTo, type OnboardingStep } from "@/lib/incorporacion/steps";
import { moveErrorMessage } from "@/lib/incorporacion/messages";
import { moveCard, type BoardCard } from "@/app/admin/incorporacion/actions";
import { ConvertDialog } from "@/components/admin/socios/convert-dialog";
import { AltaDialog } from "@/components/admin/incorporacion/alta-dialog";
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
  planConfigured,
  canRegisterAlta,
  altaDefault,
  plan,
}: {
  initialCards: BoardCard[];
  assignees: Assignee[];
  planConfigured: boolean;
  canRegisterAlta: boolean;
  altaDefault: number | null;
  plan: IncorporacionPlan;
}) {
  const router = useRouter();
  const [cards, setCards] = useState(initialCards);
  const [seen, setSeen] = useState(initialCards);
  const [now] = useState(() => Date.now());
  const [message, setMessage] = useState<string | null>(null);
  const [convertFor, setConvertFor] = useState<BoardCard | null>(null);
  const [altaFor, setAltaFor] = useState<BoardCard | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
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

  /** Un paso. Devuelve la tarjeta ya movida, o null si hay que frenar (error, o un diálogo que completar). */
  async function moveOne(card: BoardCard, to: OnboardingStep): Promise<BoardCard | null> {
    const verdict = canMove(card.step, to, planConfigured);
    if (!verdict.ok) {
      setMessage(moveErrorMessage(verdict.reason));
      return null;
    }
    if (verdict.needs === "pago_alta" && !canRegisterAlta) {
      setMessage("Solo Presidencia puede registrar el alta, desde la ficha de la tarjeta.");
      return null;
    }

    // convertir y cobrar tienen su propio diálogo: el servidor confirma que se puede y la tarjeta no se mueve todavía
    if (verdict.needs) {
      const res = await moveCard(card.id, to);
      if (!res.ok) {
        setMessage(moveErrorMessage(res.error));
        return null;
      }
      if (res.needs === "convertir") setConvertFor(card);
      if (res.needs === "pago_alta") setAltaFor(card);
      return null;
    }

    const moved = { ...card, step: to, step_changed_at: new Date().toISOString(), overdue: false };
    setCards((cs) => cs.map((c) => (c.id === card.id ? moved : c)));
    const res = await moveCard(card.id, to);
    if (!res.ok) {
      setCards((cs) => cs.map((c) => (c.id === card.id ? card : c)));
      setMessage(moveErrorMessage(res.error));
      if (res.error === "cambio_concurrente" || res.error === "no_encontrada") router.refresh();
      return null;
    }
    return moved;
  }

  /** Mueve la tarjeta hasta `to`. Soltarla lejos recorre los pasos del medio; se frena en el que pide convertir o cobrar. */
  async function move(card: BoardCard, to: OnboardingStep) {
    setMessage(null);
    let current = card;
    let moved = false;
    for (const step of pathTo(card.step, to)) {
      const next = await moveOne(current, step);
      if (!next) break;
      current = next;
      moved = true;
    }
    if (moved) router.refresh();
  }

  function advance(card: BoardCard) {
    const to = nextStep(card.step);
    if (to && to !== "activa") void move(card, to);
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
    setConvertFor(null);
    setAltaFor(null);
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
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-4 md:overflow-visible md:px-0">
          {BOARD_STEPS.map((step) => {
            const list = inStep(step);
            return (
              <Column key={step} step={step} count={list.length}>
                {list.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-neutral-400">Nadie en este paso.</p>
                ) : (
                  list.map((c) => (
                    <Card
                      key={c.id}
                      card={c}
                      now={now}
                      assigneeName={c.assigned_to ? (names.get(c.assigned_to) ?? null) : null}
                      onAdvance={advance}
                      onOpen={(c) => setOpenId(c.id)}
                    />
                  ))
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

      {open && !altaFor && (
        <DetailDrawer
          key={open.id}
          card={open}
          plan={plan}
          assignees={assignees}
          canRegisterAlta={canRegisterAlta}
          onClose={() => setOpenId(null)}
          onRegisterAlta={(c) => setAltaFor(c)}
          onChanged={() => router.refresh()}
        />
      )}
      {convertFor && <ConvertDialog leadId={convertFor.lead_id} onClose={() => setConvertFor(null)} onDone={done} />}
      {altaFor && (
        <AltaDialog cardId={altaFor.id} name={altaFor.name} defaultAmount={altaDefault} onClose={() => setAltaFor(null)} onDone={done} />
      )}
    </div>
  );
}
