"use client";

import { useState } from "react";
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
    <div className="space-y-5">
      <div role="tablist" className="flex gap-1 border-b border-neutral-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm",
              tab === t.key
                ? "border-neutral-900 font-medium text-neutral-900"
                : "border-transparent text-neutral-500 hover:text-neutral-900",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{panels[tab]}</div>
    </div>
  );
}
