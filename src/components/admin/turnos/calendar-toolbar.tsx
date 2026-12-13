"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, ZoomIn, ZoomOut } from "lucide-react";
import { rangeTitle, shiftAnchor, type View } from "./calendar-math";
import { ZOOMS, useAgendaControls } from "./agenda-controls";
import { Segmented } from "@/components/admin/ui/segmented";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { cn } from "@/lib/utils";

const VIEWS: { value: View; label: string }[] = [
  { value: "dia", label: "Día" },
  { value: "3dias", label: "3 días" },
  { value: "semana", label: "Semana" },
  { value: "mes", label: "Mes" },
];

export function turnosHref(p: { medico: string; vista: View; fecha: string }) {
  return `/admin/turnos?medico=${p.medico}&vista=${p.vista}&fecha=${p.fecha}`;
}

type Nav = { doctorId: string; view: View; anchor: string };

export function CalendarToolbar({
  doctors,
  doctorId,
  view,
  anchor,
  today,
  hideChips = false,
}: {
  doctors: { id: string; full_name: string; active: boolean; /** Turnos del período visible (y cuántos esperan verificación de pago). */ turnos?: { total: number; porVerificar: number } }[];
  doctorId: string;
  view: View;
  anchor: string;
  today: string;
  /** El Médico solo tiene su agenda: no hay a quién elegir. */
  hideChips?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // El cambio se refleja AL INSTANTE en la barra (título, vista, médico); la grilla se recarga detrás con su esqueleto.
  const [nav, setNav] = useOptimistic<Nav, Partial<Nav>>({ doctorId, view, anchor }, (cur, patch) => ({ ...cur, ...patch }));
  const { zoom, stepZoom, showInactive, setShowInactive, fullscreen, canFullscreen, toggleFullscreen } = useAgendaControls();

  const hrefFor = (patch: Partial<Nav>) => {
    const n = { ...nav, ...patch };
    return turnosHref({ medico: n.doctorId, vista: n.view, fecha: n.anchor });
  };
  const go = (patch: Partial<Nav>) =>
    startTransition(() => {
      setNav(patch);
      router.push(hrefFor(patch), { scroll: false });
    });
  // Click normal: navegación fluida; con Cmd/Ctrl/Shift o botón del medio, el navegador abre la pestaña como siempre.
  const onLink = (patch: Partial<Nav>) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    go(patch);
  };

  const navBtn = "inline-flex items-center rounded-md border border-neutral-300 px-2.5 py-1.5 text-sm max-md:min-h-10 max-md:rounded-full max-md:px-4 transition-colors hover:bg-neutral-100 active:scale-95";
  return (
    <div className="relative space-y-3">
      {!hideChips && (
        <div className="flex flex-wrap gap-2 max-md:-mx-4 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:pb-1 max-md:[scrollbar-width:none]" role="tablist" aria-label="Médico">
          {doctors.map((d) => (
            <Link
              key={d.id}
              href={hrefFor({ doctorId: d.id })}
              onClick={onLink({ doctorId: d.id })}
              scroll={false}
              role="tab"
              aria-selected={d.id === nav.doctorId}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-all duration-200 active:scale-95 max-md:shrink-0 max-md:whitespace-nowrap max-md:px-4 max-md:py-2",
                d.id === nav.doctorId ? "border-neutral-900 bg-neutral-900 text-white max-md:border-m-primary max-md:bg-m-primary" : "border-neutral-300 hover:bg-neutral-100",
                !d.active && d.id !== nav.doctorId && "opacity-60",
              )}
            >
              {d.full_name}
              {d.active ? "" : " (inactivo)"}
              {d.turnos && d.turnos.total > 0 && (
                <span
                  title={`${d.turnos.total} ${d.turnos.total === 1 ? "turno" : "turnos"} en este período${d.turnos.porVerificar ? ` · ${d.turnos.porVerificar} por verificar` : ""}`}
                  className={cn(
                    "ml-2 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold",
                    d.turnos.porVerificar > 0 ? "bg-amber-400 text-amber-950" : d.id === nav.doctorId ? "bg-white/20 text-white" : "bg-neutral-200 text-neutral-700",
                  )}
                >
                  {d.turnos.total}
                </span>
              )}
            </Link>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={hrefFor({ anchor: today })} onClick={onLink({ anchor: today })} scroll={false} className={navBtn}>
            Hoy
          </Link>
          <Link
            href={hrefFor({ anchor: shiftAnchor(nav.view, nav.anchor, -1) })}
            onClick={onLink({ anchor: shiftAnchor(nav.view, nav.anchor, -1) })}
            scroll={false}
            aria-label="Anterior"
            className={navBtn}
          >
            <ChevronLeft className="size-4" />
          </Link>
          <Link
            href={hrefFor({ anchor: shiftAnchor(nav.view, nav.anchor, 1) })}
            onClick={onLink({ anchor: shiftAnchor(nav.view, nav.anchor, 1) })}
            scroll={false}
            aria-label="Siguiente"
            className={navBtn}
          >
            <ChevronRight className="size-4" />
          </Link>
          <h2 className="ml-2 text-base font-semibold capitalize max-md:font-pub-serif max-md:text-xl max-md:font-medium" aria-live="polite">
            {rangeTitle(nav.view, nav.anchor)}
          </h2>
        </div>
        <Segmented aria-label="Vista" value={nav.view} onChange={(v) => go({ view: v as View })} options={VIEWS} />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
        <Checkbox
          checked={showInactive}
          onChange={(e) => setShowInactive(e.target.checked)}
          label="Mostrar cancelados y ausentes"
        />
        {nav.view !== "mes" && (
          <div className="inline-flex items-center overflow-hidden rounded-md border border-neutral-300 max-md:hidden" role="group" aria-label="Zoom">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              disabled={zoom === ZOOMS[0]}
              aria-label="Alejar"
              className="px-2 py-1.5 transition-colors hover:bg-neutral-100 disabled:opacity-40"
            >
              <ZoomOut className="size-4" />
            </button>
            <span className="min-w-12 text-center text-xs tabular-nums" aria-live="polite">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={zoom === ZOOMS[ZOOMS.length - 1]}
              aria-label="Acercar"
              className="px-2 py-1.5 transition-colors hover:bg-neutral-100 disabled:opacity-40"
            >
              <ZoomIn className="size-4" />
            </button>
          </div>
        )}
        {canFullscreen && (
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 py-1.5 transition-colors hover:bg-neutral-100 active:scale-95 max-md:hidden"
          >
            {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            {fullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
          </button>
        )}
      </div>

      {/* Barra de carga: se ve apenas se hace click, hasta que llega la agenda nueva. */}
      <div aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 -bottom-1 h-0.5 overflow-hidden rounded-full transition-opacity duration-200", pending ? "opacity-100" : "opacity-0")}>
        <div className="tgg-indeterminate h-full w-1/3 rounded-full bg-emerald-600" />
      </div>
    </div>
  );
}
