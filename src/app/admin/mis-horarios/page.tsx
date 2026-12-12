import { requirePermission } from "@/lib/auth/roles";
import {
  addTimeOff,
  getDoctor,
  removeTimeOff,
  setDoctorAvailability,
  setDoctorDateRanges,
  setDoctorScheduleMode,
  type ScheduleModeValue,
  type DateRange,
  type AvailabilityBlock,
  type TimeOffInput,
} from "../medicos/actions";
import { ScheduleEditor } from "@/components/admin/medicos/schedule-editor";
import { TimeOffEditor } from "@/components/admin/medicos/time-off-editor";

export const dynamic = "force-dynamic";

// El médico edita sus propios bloques de atención y sus licencias. Las acciones vuelven a verificar
// que la ficha sea la suya.
export default async function MisHorariosPage() {
  const profile = await requirePermission("horarios.propios");
  const doctorId = profile.doctor_id;
  const d = doctorId ? await getDoctor(doctorId) : null;

  if (doctorId && !d) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Mis horarios</h1>
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
          No pudimos cargar tus horarios. Recargá la página; si sigue igual, avisale a quien administra el sistema.
        </p>
      </div>
    );
  }
  if (!doctorId || !d) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Mis horarios</h1>
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
          Esta sección es para usuarios con rol Médico. Si tenés que atender, pedile al Presidente que te asigne ese rol en Ajustes → Roles de la ONG.
        </p>
      </div>
    );
  }

  async function saveAvailability(blocks: AvailabilityBlock[]) {
    "use server";
    return setDoctorAvailability(doctorId!, blocks);
  }
  async function onSetMode(mode: ScheduleModeValue) {
    "use server";
    return setDoctorScheduleMode(doctorId!, mode);
  }
  async function saveDate(date: string, ranges: DateRange[]) {
    "use server";
    return setDoctorDateRanges(doctorId!, date, ranges);
  }
  async function onAddTimeOff(t: TimeOffInput) {
    "use server";
    return addTimeOff(doctorId!, t);
  }
  async function onRemoveTimeOff(timeOffId: string) {
    "use server";
    return removeTimeOff(timeOffId);
  }

  return (
    <div className="max-w-5xl space-y-8">
      <h1 className="text-lg font-semibold">Mis horarios</h1>
      <section className="space-y-3" aria-labelledby="h-sem">
        <h2 id="h-sem" className="text-base font-semibold">Mi agenda</h2>
        <p className="text-sm text-neutral-600">Armá tu agenda como te quede mejor: un horario fijo por día de la semana, o un mes a medida día por día. Los pacientes solo pueden reservar dentro de tus horarios.</p>
        <ScheduleEditor availability={d.availability} onSaveWeekly={saveAvailability} onSaveDate={saveDate} onSetMode={onSetMode} mode={d.schedule_mode} />
      </section>
      <section className="space-y-3" aria-labelledby="h-lic">
        <h2 id="h-lic" className="text-base font-semibold">Licencias y ausencias</h2>
        <TimeOffEditor items={d.time_off} onAdd={onAddTimeOff} onRemove={onRemoveTimeOff} />
      </section>
    </div>
  );
}
