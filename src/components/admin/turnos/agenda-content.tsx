import Link from "next/link";
import { getContactNames, getDoctorAgenda, getLinkCodes } from "@/app/admin/turnos/actions";
import { CalendarShell } from "./calendar-shell";
import type { View } from "./calendar-math";

/** Trae la agenda del período (suspende mientras tanto: la página muestra el esqueleto) y la muestra con entrada suave. */
export async function AgendaContent({
  doctor,
  tz,
  view,
  anchor,
  today,
  range,
  isAdmin,
  canManage,
}: {
  doctor: { id: string; full_name: string; active: boolean } | null;
  tz: string;
  view: View;
  anchor: string;
  today: string;
  range: { from: string; to: string };
  isAdmin: boolean;
  canManage: boolean;
}) {
  if (!doctor) {
    return (
      <p role="alert" className="tgg-rise rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        No encontramos al médico elegido.
      </p>
    );
  }
  let agenda: Awaited<ReturnType<typeof getDoctorAgenda>>;
  try {
    agenda = await getDoctorAgenda(doctor.id, range);
  } catch {
    return (
      <p role="alert" className="tgg-rise rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        No pudimos cargar la agenda. Probá de nuevo.
      </p>
    );
  }
  const contactIds = [...new Set(agenda.appointments.map((a) => a.contact_id))];
  const [names, codes] = await Promise.all([getContactNames(contactIds), getLinkCodes(contactIds)]);

  return (
    <div className="tgg-rise">
      <p className="mb-2 text-sm text-neutral-600">
        Agenda de <strong className="text-neutral-900">{doctor.full_name}</strong> ·{" "}
        {agenda.appointments.filter((a) => a.status !== "cancelado" && a.status !== "ausente").length} en este período
        {canManage && (
          <>
            {" · "}
            <Link href={`/admin/medicos/${doctor.id}`} className="underline hover:text-neutral-900">
              Ver horarios habilitados
            </Link>
          </>
        )}
      </p>
      <CalendarShell
        doctor={doctor}
        tz={tz}
        view={view}
        anchor={anchor}
        today={today}
        range={range}
        slots={agenda.slots}
        appointments={agenda.appointments}
        names={names}
        codes={codes}
        isAdmin={isAdmin}
        canManage={canManage}
      />
    </div>
  );
}
