"use client";

import { useEffect, useState } from "react";
import { Maximize2, Minimize2, ZoomIn, ZoomOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { rescheduleAppointment, type AppointmentRow } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { daysBetween, type View } from "./calendar-math";
import { BASE_PX_PER_HOUR, TimeGrid } from "./time-grid";
import { MobileList } from "./mobile-list";
import { MonthGrid } from "./month-grid";
import { errorMessage } from "./helpers";
import { turnosHref } from "./calendar-toolbar";
import { BookDialog } from "./book-dialog";
import { AppointmentPopover } from "./appointment-popover";

export type ShellProps = {
  doctor: { id: string; full_name: string; active: boolean };
  tz: string;
  view: View;
  anchor: string;
  today: string;
  range: { from: string; to: string };
  slots: Slot[];
  appointments: AppointmentRow[];
  names: Record<string, string>;
  codes: Record<string, string>;
  isAdmin: boolean;
  /** Gestión completa (reservar, editar, reprogramar, cancelar). El Médico solo marca atendido/ausente. */
  canManage?: boolean;
};

const ZOOMS = [80, 100, 120, 150, 200];

export function CalendarShell(props: ShellProps) {
  const { doctor, tz, view, today, range, slots, appointments, names, codes, isAdmin } = props;
  const canManage = props.canManage ?? true;
  const router = useRouter();
  const [booking, setBooking] = useState<Slot | null>(null);
  const [open, setOpen] = useState<AppointmentRow | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [showInactive, setShowInactive] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- detección de soporte tras montar
    setCanFullscreen(typeof document !== "undefined" && !!document.fullscreenEnabled);
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.getElementById("agenda-root")?.requestFullscreen();
    } catch {
      /* el navegador lo bloqueó: no pasa nada */
    }
  }
  const stepZoom = (dir: -1 | 1) => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))]);
  const shown = showInactive ? appointments : appointments.filter((a) => a.status !== "cancelado" && a.status !== "ausente");
  const days = daysBetween(range.from, range.to);

  async function onMove(id: string, startsAt: string) {
    setMoveError(null);
    const res = await rescheduleAppointment(id, startsAt);
    if (res.ok) router.refresh();
    else {
      setMoveError(errorMessage(res.error));
      if (res.error === "slot_ocupado" || res.error === "slot_invalido") router.refresh();
    }
  }

  return (
    <div className="space-y-3">
      {!doctor.active && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          Este médico está inactivo: no se pueden reservar turnos nuevos.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-neutral-500">Horarios en hora del club ({tz}).</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="size-4"
            />
            Mostrar cancelados y ausentes
          </label>
          {view !== "mes" && (
            <div className="inline-flex items-center overflow-hidden rounded-md border border-neutral-300" role="group" aria-label="Zoom">
              <button
                type="button"
                onClick={() => stepZoom(-1)}
                disabled={zoom === ZOOMS[0]}
                aria-label="Alejar"
                className="px-2 py-1.5 hover:bg-neutral-100 disabled:opacity-40"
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
                className="px-2 py-1.5 hover:bg-neutral-100 disabled:opacity-40"
              >
                <ZoomIn className="size-4" />
              </button>
            </div>
          )}
          {canFullscreen && (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 py-1.5 hover:bg-neutral-100"
            >
              {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              {fullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
            </button>
          )}
        </div>
      </div>
      {moveError && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {moveError}
        </p>
      )}
      {view !== "mes" && (
        <>
          <div className="hidden md:block">
            <TimeGrid
              days={days}
              tz={tz}
              today={today}
              slots={slots}
              appointments={shown}
              names={names}
              doctorActive={doctor.active && canManage}
              onBook={setBooking}
              onOpen={setOpen}
              onMove={canManage ? onMove : undefined}
              pxPerHour={Math.round((BASE_PX_PER_HOUR * zoom) / 100)}
            />
          </div>
          <div className="md:hidden">
            <MobileList
              days={days}
              tz={tz}
              today={today}
              slots={slots}
              appointments={shown}
              names={names}
              doctorActive={doctor.active && canManage}
              onBook={setBooking}
              onOpen={setOpen}
            />
          </div>
        </>
      )}
      {view === "mes" && (
        <MonthGrid
          from={range.from}
          to={range.to}
          anchor={props.anchor}
          today={today}
          tz={tz}
          appointments={shown}
          names={names}
          hrefForDay={(d) => turnosHref({ medico: doctor.id, vista: "dia", fecha: d })}
        />
      )}
      {booking && (
        <BookDialog
          doctorId={doctor.id}
          doctorName={doctor.full_name}
          slot={booking}
          tz={tz}
          onClose={() => setBooking(null)}
        />
      )}
      {open && (
        <AppointmentPopover
          appointment={open}
          tz={tz}
          patient={names[open.contact_id] ?? "Paciente"}
          code={codes[open.contact_id]}
          isAdmin={isAdmin}
          canManage={canManage}
          onClose={() => setOpen(null)}
          onRemoved={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
