import { Suspense } from "react";
import Link from "next/link";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { scopeDoctorId } from "@/lib/auth/scope";
import { getDoctorTurnCounts, type DoctorTurnCounts } from "@/app/admin/turnos/actions";
import { listDoctors } from "@/app/admin/medicos/actions";
import { getClubTz } from "@/lib/time/zone";
import { CalendarToolbar } from "@/components/admin/turnos/calendar-toolbar";
import { AgendaControlsProvider } from "@/components/admin/turnos/agenda-controls";
import { AgendaSkeleton } from "@/components/admin/turnos/agenda-skeleton";
import { AgendaContent } from "@/components/admin/turnos/agenda-content";
import { isValidDate, parseView, visibleRange } from "@/components/admin/turnos/calendar-math";

export const dynamic = "force-dynamic";

export default async function TurnosPage({
  searchParams,
}: {
  searchParams: Promise<{ medico?: string; vista?: string; fecha?: string }>;
}) {
  const [sp, tz, allDoctors, profile] = await Promise.all([
    searchParams,
    getClubTz(),
    listDoctors(),
    requireAnyPermission("turnos.todos", "turnos.propios"),
  ]);
  const scope = scopeDoctorId(profile, "turnos");
  // El Médico solo ve su agenda; Presidente y Administración, la de todos.
  const doctors = scope === "all" ? allDoctors : allDoctors.filter((d) => d.id === scope);

  if (scope === null) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Turnos</h1>
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
          Esta sección es para usuarios con rol Médico. Si tenés que atender, pedile al Presidente que te asigne ese rol en Ajustes → Roles de la ONG.
        </p>
      </div>
    );
  }

  if (doctors.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Turnos</h1>
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
          Todavía no hay médicos cargados.{" "}
          <Link href="/admin/medicos" className="underline">
            Cargá uno en Médicos
          </Link>{" "}
          para armar su agenda.
        </p>
      </div>
    );
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const view = parseView(sp.vista);
  const anchor = isValidDate(sp.fecha) ? sp.fecha : today;
  const range = visibleRange(view, anchor);
  const requested = sp.medico ? doctors.find((d) => d.id === sp.medico) : undefined;
  const doctor = requested ?? (sp.medico ? undefined : (doctors.find((d) => d.active) ?? doctors[0]));
  const counts: DoctorTurnCounts = scope === "all" ? await getDoctorTurnCounts(range).catch(() => ({})) : {};
  const chips = doctors.map((d) => ({ id: d.id, full_name: d.full_name, active: d.active, turnos: counts[d.id] }));

  return (
    <div id="agenda-root" className="space-y-4 [&:fullscreen]:overflow-auto [&:fullscreen]:bg-white [&:fullscreen]:p-6">
      <h1 className="text-lg font-semibold">Turnos</h1>
      <AgendaControlsProvider>
        <CalendarToolbar doctors={chips} doctorId={doctor?.id ?? ""} view={view} anchor={anchor} today={today} hideChips={scope !== "all"} />
        {/* La clave hace que, al cambiar de período, médico o vista, se muestre el esqueleto al instante mientras llega la agenda. */}
        <Suspense key={`${doctor?.id ?? "-"}|${view}|${anchor}`} fallback={<AgendaSkeleton view={view} />}>
          <AgendaContent
            doctor={doctor ? { id: doctor.id, full_name: doctor.full_name, active: doctor.active } : null}
            tz={tz}
            view={view}
            anchor={anchor}
            today={today}
            range={range}
            isAdmin={canProfile(profile, "eliminar")}
            canManage={canProfile(profile, "turnos.todos")}
          />
        </Suspense>
      </AgendaControlsProvider>
    </div>
  );
}
