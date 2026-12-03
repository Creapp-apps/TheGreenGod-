import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { rangeTitle, shiftAnchor, type View } from "./calendar-math";
import { cn } from "@/lib/utils";

const VIEWS: { key: View; label: string }[] = [
  { key: "dia", label: "Día" },
  { key: "3dias", label: "3 días" },
  { key: "semana", label: "Semana" },
  { key: "mes", label: "Mes" },
];

export function turnosHref(p: { medico: string; vista: View; fecha: string }) {
  return `/admin/turnos?medico=${p.medico}&vista=${p.vista}&fecha=${p.fecha}`;
}

export function CalendarToolbar({
  doctors,
  doctorId,
  view,
  anchor,
  today,
  hideChips = false,
}: {
  doctors: { id: string; full_name: string; active: boolean }[];
  doctorId: string;
  view: View;
  anchor: string;
  today: string;
  /** El Médico solo tiene su agenda: no hay a quién elegir. */
  hideChips?: boolean;
}) {
  const href = (over: Partial<{ medico: string; vista: View; fecha: string }>) =>
    turnosHref({ medico: doctorId, vista: view, fecha: anchor, ...over });
  const nav = "inline-flex items-center rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm hover:bg-neutral-100";
  return (
    <div className="space-y-3">
      {!hideChips && (
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Médico">
        {doctors.map((d) => (
          <Link
            key={d.id}
            href={href({ medico: d.id })}
            role="tab"
            aria-selected={d.id === doctorId}
            className={cn(
              "rounded-full border px-3 py-1 text-sm transition-colors",
              d.id === doctorId
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-neutral-300 hover:bg-neutral-100",
              !d.active && d.id !== doctorId && "opacity-60",
            )}
          >
            {d.full_name}
            {d.active ? "" : " (inactivo)"}
          </Link>
        ))}
      </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={href({ fecha: today })} className={nav}>
            Hoy
          </Link>
          <Link href={href({ fecha: shiftAnchor(view, anchor, -1) })} aria-label="Anterior" className={nav}>
            <ChevronLeft className="size-4" />
          </Link>
          <Link href={href({ fecha: shiftAnchor(view, anchor, 1) })} aria-label="Siguiente" className={nav}>
            <ChevronRight className="size-4" />
          </Link>
          <h2 className="ml-2 text-base font-semibold capitalize">{rangeTitle(view, anchor)}</h2>
        </div>
        <div className="flex overflow-hidden rounded-md border border-neutral-300 text-sm">
          {VIEWS.map((v) => (
            <Link
              key={v.key}
              href={href({ vista: v.key })}
              aria-current={v.key === view ? "page" : undefined}
              className={cn("px-3 py-1.5", v.key === view ? "bg-neutral-900 text-white" : "hover:bg-neutral-100")}
            >
              {v.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
