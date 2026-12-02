"use client";

import { useState } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "datos", label: "Datos" },
  { key: "horarios", label: "Horarios semanales" },
  { key: "licencias", label: "Licencias" },
] as const;
type Key = (typeof TABS)[number]["key"];

export function DoctorTabs({
  datos,
  horarios,
  licencias,
}: {
  datos: React.ReactNode;
  horarios: React.ReactNode;
  licencias: React.ReactNode;
}) {
  const [tab, setTab] = useState<Key>("datos");
  const panels: Record<Key, React.ReactNode> = { datos, horarios, licencias };
  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-5">
        <LayoutGroup id="doctor-tabs">
          <div role="tablist" className="flex gap-1 border-b border-neutral-200">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                type="button"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  "relative px-3 py-2 text-sm transition-colors duration-200",
                  tab === t.key ? "font-medium text-neutral-900" : "text-neutral-500 hover:text-neutral-900",
                )}
              >
                {t.label}
                {tab === t.key ? (
                  <motion.span
                    layoutId="doctor-tab-underline"
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-px h-0.5 bg-neutral-900"
                    transition={{ type: "spring", stiffness: 520, damping: 40, mass: 0.8 }}
                  />
                ) : null}
              </button>
            ))}
          </div>
        </LayoutGroup>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            role="tabpanel"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
          >
            {panels[tab]}
          </motion.div>
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
