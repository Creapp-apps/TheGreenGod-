import { notFound, redirect } from "next/navigation";
import { requireAnyPermission } from "@/lib/auth/roles";
import { getAppointment, getContactNames } from "../../actions";
import { getClubTz } from "@/lib/time/zone";
import { ConsultationWizard } from "@/components/admin/turnos/consultation-wizard";

export const dynamic = "force-dynamic";

export default async function ConsultaPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAnyPermission("turnos.todos", "turnos.propios");
  const { id } = await params;
  const [appt, tz] = await Promise.all([getAppointment(id), getClubTz()]);
  if (!appt) notFound();
  // Solo se atiende un turno confirmado (o se retoma/consulta uno ya atendido).
  if (appt.status !== "confirmado" && appt.status !== "atendido") redirect("/admin/turnos");
  const names = await getContactNames([appt.contact_id]);
  const when = new Intl.DateTimeFormat("es-AR", { timeZone: tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(appt.starts_at));
  return (
    <ConsultationWizard
      appointmentId={appt.id}
      patient={names[appt.contact_id] ?? "Paciente"}
      whenLabel={when}
      meetingUrl={appt.meeting_url}
      intake={appt.intake ?? null}
      initial={appt.consultation?.values ?? {}}
      alreadyDone={appt.status === "atendido" || !!appt.consultation?.done}
    />
  );
}
