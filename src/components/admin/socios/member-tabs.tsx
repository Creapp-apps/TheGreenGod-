"use client";

import Link from "next/link";
import { useState } from "react";
import { LayoutGroup, MotionConfig, motion } from "motion/react";
import { CalendarDays, FileText, HeartPulse, Pencil, ScrollText, StickyNote, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ALL: { key: string; label: string; Icon: LucideIcon }[] = [
  { key: "reprocann", label: "Trámite REPROCANN", Icon: ScrollText },
  { key: "clinica", label: "Historia clínica", Icon: HeartPulse },
  { key: "documentos", label: "Documentos", Icon: FileText },
  { key: "turnos", label: "Turnos", Icon: CalendarDays },
  { key: "cuotas", label: "Cuotas", Icon: Wallet },
  { key: "notas", label: "Notas", Icon: StickyNote },
  { key: "editar", label: "Editar", Icon: Pencil },
];

const PILL = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as const;

/** Pestañas de la ficha: ocupan solo lo necesario y la pastilla se desliza entre secciones. */
export function MemberTabs({ memberId, current, canEdit, clinical = false }: { memberId: string; current: string; canEdit: boolean; clinical?: boolean }) {
  const tabs = ALL.filter((t) => (canEdit || t.key !== "editar") && (clinical || (t.key !== "clinica" && t.key !== "documentos")));
  // Resalta el destino al instante, sin esperar a que cargue la sección.
  const [target, setTarget] = useState<{ key: string; from: string } | null>(null);
  const active = target && target.from === current ? target.key : current;

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id="member-tabs">
        <nav aria-label="Secciones de la ficha" className="flex w-fit max-w-full flex-wrap gap-1 rounded-2xl border border-neutral-200/70 bg-white p-1.5 shadow-sm">
          {tabs.map(({ key, label, Icon }) => (
            <Link
              key={key}
              href={`/admin/socios/${memberId}?tab=${key}`}
              scroll={false}
              aria-current={active === key ? "page" : undefined}
              onClick={() => setTarget({ key, from: current })}
              className={cn(
                "relative inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm transition-colors duration-200",
                active === key ? "font-medium text-white" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
              )}
            >
              {active === key && (
                <motion.span layoutId="member-tab-pill" aria-hidden="true" className="absolute inset-0 rounded-xl bg-neutral-900 shadow-sm" transition={PILL} />
              )}
              <Icon className="relative size-4" aria-hidden="true" />
              <span className="relative">{label}</span>
            </Link>
          ))}
        </nav>
      </LayoutGroup>
    </MotionConfig>
  );
}
