import { listDoctors } from "@/app/admin/medicos/actions";
import { getClubTz } from "@/lib/time/zone";
import { getContactNames, getDoctorAgenda } from "./actions";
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
  const doctors = await listDoctors();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const from = isDate(sp.desde) ? sp.desde! : today;
  let to = isDate(sp.hasta) ? sp.hasta! : new Date(Date.parse(`${from}T00:00:00Z`) + 6 * DAY_MS).toISOString().slice(0, 10);
  if (to < from) to = from;
  // Tope de 31 días para no generar agendas gigantes.
  const maxTo = new Date(Date.parse(`${from}T00:00:00Z`) + 30 * DAY_MS).toISOString().slice(0, 10);
  if (to > maxTo) to = maxTo;

  const doctor = doctors.find((d) => d.id === sp.medico);
  const agenda = doctor ? await getDoctorAgenda(doctor.id, { from, to }) : null;
  const names = agenda ? await getContactNames([...new Set(agenda.appointments.map((a) => a.contact_id))]) : {};

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Turnos</h1>
      <form action="/admin/turnos" className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-neutral-600">Médico</span>
          <select
            name="medico"
            defaultValue={doctor?.id ?? ""}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          >
            <option value="">Elegí un médico</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.full_name}
                {d.active ? "" : " (inactivo)"}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-neutral-600">Desde</span>
          <input type="date" name="desde" defaultValue={from} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-neutral-600">Hasta</span>
          <input type="date" name="hasta" defaultValue={to} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm" />
        </label>
        <button type="submit" className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800">
          Ver agenda
        </button>
      </form>

      {!doctor || !agenda ? (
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
        />
      )}
    </div>
  );
}
