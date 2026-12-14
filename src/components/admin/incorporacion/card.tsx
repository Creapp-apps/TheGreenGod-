"use client";

import { useDraggable } from "@dnd-kit/core";
import { motion, useReducedMotion } from "motion/react";
import { AlertTriangle, ArrowRight, GripVertical, PartyPopper } from "lucide-react";
import { cn } from "@/lib/utils";
import { nextStep, type OnboardingStep } from "@/lib/incorporacion/steps";
import { STEP_LABEL as LABELS } from "@/lib/incorporacion/labels";
import type { BoardCard } from "@/app/admin/incorporacion/actions";

export const STEP_LABEL = LABELS as Record<OnboardingStep, string>;

const DAY = 86_400_000;

export function daysIn(card: Pick<BoardCard, "step_changed_at">, now: number): number {
  return Math.max(0, Math.floor((now - new Date(card.step_changed_at).getTime()) / DAY));
}

type CardProps = {
  card: BoardCard;
  now: number;
  assigneeName: string | null;
  onAdvance: (card: BoardCard) => void;
  onOpen: (card: BoardCard) => void;
};

/** Contenido visual de la tarjeta. Lo usan la tarjeta del tablero y la copia que flota mientras se arrastra. */
export function CardBody({ card, now, assigneeName, onAdvance, onOpen, grip = true }: CardProps & { grip?: boolean }) {
  const days = daysIn(card, now);
  const next = nextStep(card.step);
  const canAdvance = next !== null;

  return (
    <>
      <div className="flex items-start gap-2">
        {grip && <GripVertical aria-hidden className="mt-0.5 hidden size-4 shrink-0 text-neutral-300 group-hover:text-neutral-500 md:block" />}
        <button type="button" onClick={() => onOpen(card)} className="min-w-0 flex-1 cursor-[inherit] text-left">
          <span className="block truncate text-sm font-medium text-neutral-900">{card.name}</span>
          <span className="mt-0.5 block text-xs text-neutral-500">
            {days === 0 ? "Hoy en este paso" : days === 1 ? "1 día en este paso" : `${days} días en este paso`}
            {assigneeName ? ` · ${assigneeName}` : " · Sin responsable"}
          </span>
        </button>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
        {card.dj_firmada ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 font-semibold text-white">
            <PartyPopper className="size-3" aria-hidden /> ¡DJ firmada! Lista para el alta
          </span>
        ) : (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">DJ sin firmar</span>
        )}
        {!card.dj_firmada && card.datos_total > 0 && (
          <span
            title={card.faltan.length ? `Falta: ${card.faltan.join(", ")}` : "Datos completos"}
            className={cn("rounded-full px-2 py-0.5", card.faltan.length ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800")}
          >
            {card.faltan.length ? `Faltan ${card.faltan.length} datos` : "Datos completos"}
          </span>
        )}
      </div>

      {card.legajo && (
        <p className="mt-2 text-[11px]">
          <span className={cn("rounded-full px-2 py-0.5", card.legajo.confirmedAt ? "bg-emerald-50 text-emerald-800" : card.legajo.sentAt ? "bg-sky-50 text-sky-800" : "bg-neutral-100 text-neutral-700")}>
            {card.legajo.confirmedAt ? "Legajo confirmado" : card.legajo.sentAt ? "Legajo enviado" : `Legajo ${card.legajo.done}/${card.legajo.total}`}
          </span>
        </p>
      )}

      {card.overdue && (
        <p className="mt-2 flex items-center gap-1 text-xs font-medium text-amber-700">
          <AlertTriangle className="size-3.5" aria-hidden /> Vencida
        </p>
      )}

      {canAdvance ? (
        <button
          type="button"
          onClick={() => onAdvance(card)}
          className="mt-2 inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
        >
          Pasar a {STEP_LABEL[next].toLowerCase()} <ArrowRight className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </>
  );
}

export const CARD_CLASS = "group rounded-xl border bg-white p-3";

/**
 * Tarjeta de una persona en el tablero. Se agarra de cualquier parte (mouse, o mantener apretado en pantallas táctiles).
 * Las que quedan en la columna se reacomodan con un resorte cuando se va una; la que se suelta llega con la animación de caída.
 */
export function Card({ draggable = true, ...props }: CardProps & { draggable?: boolean }) {
  const { card } = props;
  const reduce = useReducedMotion();
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, data: { card }, disabled: !draggable });

  return (
    <motion.div
      ref={setNodeRef}
      layout={reduce ? false : "position"}
      transition={{ type: "spring", stiffness: 520, damping: 40, mass: 0.8 }}
      {...listeners}
      className={cn(
        CARD_CLASS,
        "touch-manipulation select-none shadow-sm",
        draggable && "cursor-grab",
        card.dj_firmada && !isDragging
          ? "tgg-victory border-2 border-emerald-500 bg-gradient-to-br from-emerald-50 to-white"
          : card.overdue
            ? "border-amber-300"
            : "border-neutral-200",
        // en el lugar de origen queda un hueco tenue mientras la tarjeta flota
        isDragging && "border-dashed opacity-35",
      )}
    >
      <CardBody {...props} grip={draggable} />
    </motion.div>
  );
}
