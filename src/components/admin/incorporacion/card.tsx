"use client";

import { useDraggable } from "@dnd-kit/core";
import { AlertTriangle, ArrowRight, GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";
import { nextStep, type OnboardingStep } from "@/lib/incorporacion/steps";
import type { BoardCard } from "@/app/admin/incorporacion/actions";

export const STEP_LABEL: Record<OnboardingStep, string> = {
  por_contactar: "Por contactar",
  contactada: "Contactada",
  condiciones_aceptadas: "Condiciones aceptadas",
  alta_pagada: "Alta pagada",
  activa: "Socio activo",
  descartada: "Descartada",
};

const DAY = 86_400_000;

export function daysIn(card: Pick<BoardCard, "step_changed_at">, now: number): number {
  return Math.max(0, Math.floor((now - new Date(card.step_changed_at).getTime()) / DAY));
}

/** Tarjeta de una persona en el tablero. Arrastrable con el mouse; en pantallas táctiles se usa el botón de siguiente paso. */
export function Card({
  card,
  now,
  assigneeName,
  onAdvance,
  onOpen,
  draggable = true,
}: {
  card: BoardCard;
  now: number;
  assigneeName: string | null;
  onAdvance: (card: BoardCard) => void;
  onOpen: (card: BoardCard) => void;
  draggable?: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, data: { card }, disabled: !draggable });
  const days = daysIn(card, now);
  const next = nextStep(card.step);
  const canAdvance = next !== null && next !== "activa";

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "group rounded-xl border bg-white p-3 shadow-sm transition-shadow",
        card.overdue ? "border-amber-300" : "border-neutral-200",
        isDragging && "opacity-40",
      )}
    >
      <div className="flex items-start gap-2">
        {draggable && (
          <button
            type="button"
            aria-label={`Mover a ${card.name}`}
            className="mt-0.5 hidden cursor-grab touch-none text-neutral-300 hover:text-neutral-500 md:block"
            {...listeners}
            {...attributes}
          >
            <GripVertical className="size-4" />
          </button>
        )}
        <button type="button" onClick={() => onOpen(card)} className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-medium text-neutral-900">{card.name}</span>
          <span className="mt-0.5 block text-xs text-neutral-500">
            {days === 0 ? "Hoy en este paso" : days === 1 ? "1 día en este paso" : `${days} días en este paso`}
            {assigneeName ? ` · ${assigneeName}` : " · Sin responsable"}
          </span>
        </button>
      </div>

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
      ) : (
        card.step === "alta_pagada" && <p className="mt-2 text-xs text-neutral-500">Falta cobrar la primera expensa.</p>
      )}
    </div>
  );
}
