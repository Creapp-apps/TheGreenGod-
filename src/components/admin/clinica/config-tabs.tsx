"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { LayoutGroup, MotionConfig, motion } from "motion/react";
import { CreditCard, FolderOpen, PenLine, UserRound, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS: { key: string; label: string; Icon: LucideIcon }[] = [
  { key: "datos", label: "Datos profesionales", Icon: UserRound },
  { key: "documentacion", label: "Documentación", Icon: FolderOpen },
  { key: "cobros", label: "Cobros", Icon: CreditCard },
  { key: "firma", label: "Mi firma", Icon: PenLine },
];
const PILL = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as const;

/**
 * Pestañas de Configuración del médico (misma pastilla deslizante que la ficha del socio).
 * Las secciones llegan ya armadas desde el servidor y el cambio es local: sin viajes al servidor, instantáneo.
 * Las no activas quedan montadas (ocultas), así lo que se estaba escribiendo no se pierde al cambiar de pestaña.
 */
export function ConfigTabs({ initial, pending = {}, panels }: { initial: string; pending?: Record<string, number>; panels: Record<string, ReactNode> }) {
  const [active, setActive] = useState(initial);
  const select = (key: string) => {
    setActive(key);
    window.history.replaceState(null, "", `/admin/configuracion?tab=${key}`); // el enlace/recarga vuelve a la misma pestaña
  };
  return (
    <>
      <MotionConfig reducedMotion="user">
        <LayoutGroup id="config-tabs">
          <nav aria-label="Secciones de configuración" className="flex w-fit max-w-full flex-wrap gap-1 rounded-2xl border border-neutral-200/70 bg-white p-1.5 shadow-sm">
            {TABS.map(({ key, label, Icon }) => (
              <Link
                key={key}
                href={`/admin/configuracion?tab=${key}`}
                scroll={false}
                aria-current={active === key ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  select(key);
                }}
                className={cn(
                  "relative inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm transition-colors duration-200",
                  active === key ? "font-medium text-white" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
                )}
              >
                {active === key && <motion.span layoutId="config-tab-pill" aria-hidden="true" className="absolute inset-0 rounded-xl bg-neutral-900 shadow-sm" transition={PILL} />}
                <Icon className="relative size-4" aria-hidden="true" />
                <span className="relative">{label}</span>
                {(pending[key] ?? 0) > 0 && (
                  <span
                    role="status"
                    aria-label={`Faltan ${pending[key]} en ${label}`}
                    className="tgg-badge relative inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold leading-5 text-white"
                  >
                    {pending[key]}
                  </span>
                )}
              </Link>
            ))}
          </nav>
        </LayoutGroup>
      </MotionConfig>
      {TABS.map(({ key }) => (
        <div key={key} hidden={active !== key} className={active === key ? "tgg-tab-in" : undefined}>
          {panels[key]}
        </div>
      ))}
    </>
  );
}
