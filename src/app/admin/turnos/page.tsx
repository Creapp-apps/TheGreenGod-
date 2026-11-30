import { getSessionProfile, hasRole } from "@/lib/auth/roles";
import { listDoctors } from "@/app/admin/medicos/actions";
import { getClubTz } from "@/lib/time/zone";
import { getContactNames, getDoctorAgenda } from "./actions";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { AgendaView } from "@/components/admin/turnos/agenda-view";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function TurnosPage({
  searchParams,
}: {
  searchParams: Promise<{ medico?: string; desde?: string; hasta?: string }>;
}) {
  const sp = await searchParams;
  const tz = await getClubTz();
  const [doctors, profile] = await Promise.all([listDoctors(), getSessionProfile()]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const from = isDate(sp.desde) ? sp.desde! : today;
  let to = isDate(sp.hasta) ? sp.hasta! : new Date(Date.parse(`${from}T00:00:00Z`) + 6 * DAY_MS).toISOString().slice(0, 10);
  if (to < from) to = from;
  // Tope de 31 días para no generar agendas gigantes.
  const maxTo = new Date(Date.parse(`${from}T00:00:00Z`) + 30 * DAY_MS).toISOString().slice(0, 10);
  if (to > maxTo) to = maxTo;

  const doctor = doctors.find((d) => d.id === sp.medico);
  let agenda: Awaited<ReturnType<typeof getDoctorAgenda>> | null = null;
  let agendaFailed = false;
  if (doctor) {
    try {
      agenda = await getDoctorAgenda(doctor.id, { from, to });
    } catch {
      agendaFailed = true;
    }
  }
  const names = agenda ? await getContactNames([...new Set(agenda.appointments.map((a) => a.contact_id))]) : {};

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Turnos</h1>
      <form action="/admin/turnos" className="flex flex-wrap items-end gap-3">
        <div className="text-sm">
          <span className="mb-1 block text-neutral-600">Médico</span>
          <Select
            name="medico"
            aria-label="Médico"
            className="min-w-52"
            defaultValue={doctor?.id ?? ""}
            options={[
              { value: "", label: "Elegí un médico" },
              ...doctors.map((d) => ({
                value: d.id,
                label: `${d.full_name}${d.active ? "" : " (inactivo)"}`,
              })),
            ]}
          />
        </div>
        <div className="text-sm">
          <span className="mb-1 block text-neutral-600">Desde</span>
          <DatePicker name="desde" aria-label="Desde" className="w-44" defaultValue={from} clearable={false} />
        </div>
        <div className="text-sm">
          <span className="mb-1 block text-neutral-600">Hasta</span>
          <DatePicker name="hasta" aria-label="Hasta" className="w-44" defaultValue={to} clearable={false} />
        </div>
        <button type="submit" className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800">
          Ver agenda
        </button>
      </form>

      {sp.medico && (!doctor || agendaFailed) ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {doctor ? "No pudimos cargar la agenda. Probá de nuevo." : "No encontramos al médico elegido."}
        </p>
      ) : !doctor || !agenda ? (
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
          Elegí un médico para ver su agenda.
        </p>
      ) : (
        <AgendaView
          doctor={{ id: doctor.id, full_name: doctor.full_name, active: doctor.active }}
          tz={tz}
          slots={agenda.slots}
          appointments={agenda.appointments}
          names={names}
          isAdmin={hasRole(profile, "admin")}
        />
      )}
    </div>
  );
}
