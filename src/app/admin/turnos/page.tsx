import Link from "next/link";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { scopeDoctorId } from "@/lib/auth/scope";
import { listDoctors } from "@/app/admin/medicos/actions";
import { getClubTz } from "@/lib/time/zone";
import { getContactNames, getDoctorAgenda, getLinkCodes } from "./actions";
import { CalendarToolbar } from "@/components/admin/turnos/calendar-toolbar";
import { CalendarShell } from "@/components/admin/turnos/calendar-shell";
import { isValidDate, parseView, visibleRange } from "@/components/admin/turnos/calendar-math";

export const dynamic = "force-dynamic";

export default async function TurnosPage({
  searchParams,
}: {
  searchParams: Promise<{ medico?: string; vista?: string; fecha?: string }>;
}) {
  const sp = await searchParams;
  const tz = await getClubTz();
  const [allDoctors, profile] = await Promise.all([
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
          Tu cuenta todavía no está vinculada a una ficha de médico. Pedile al Presidente que la vincule en Ajustes → Roles de la ONG.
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
  const chips = doctors.map((d) => ({ id: d.id, full_name: d.full_name, active: d.active }));

  let agenda: Awaited<ReturnType<typeof getDoctorAgenda>> | null = null;
  let agendaFailed = false;
  if (doctor) {
    try {
      agenda = await getDoctorAgenda(doctor.id, range);
    } catch {
      agendaFailed = true;
    }
  }
  const contactIds = agenda ? [...new Set(agenda.appointments.map((a) => a.contact_id))] : [];
  const [names, codes] = await Promise.all([getContactNames(contactIds), getLinkCodes(contactIds)]);

  return (
    <div id="agenda-root" className="space-y-4 [&:fullscreen]:overflow-auto [&:fullscreen]:bg-white [&:fullscreen]:p-6">
      <h1 className="text-lg font-semibold">Turnos</h1>
      <CalendarToolbar doctors={chips} doctorId={doctor?.id ?? ""} view={view} anchor={anchor} today={today} hideChips={scope !== "all"} />
      {!doctor || agendaFailed || !agenda ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {doctor ? "No pudimos cargar la agenda. Probá de nuevo." : "No encontramos al médico elegido."}
        </p>
      ) : (
        <CalendarShell
          doctor={{ id: doctor.id, full_name: doctor.full_name, active: doctor.active }}
          tz={tz}
          view={view}
          anchor={anchor}
          today={today}
          range={range}
          slots={agenda.slots}
          appointments={agenda.appointments}
          names={names}
          codes={codes}
          isAdmin={canProfile(profile, "eliminar")}
          canManage={canProfile(profile, "turnos.todos")}
        />
      )}
    </div>
  );
}
