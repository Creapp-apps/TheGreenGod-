import { requirePermission } from "@/lib/auth/roles";
import {
  addTimeOff,
  getDoctor,
  removeTimeOff,
  setDoctorAvailability,
  type AvailabilityBlock,
  type TimeOffInput,
} from "../medicos/actions";
import { AvailabilityEditor } from "@/components/admin/medicos/availability-editor";
import { TimeOffEditor } from "@/components/admin/medicos/time-off-editor";

export const dynamic = "force-dynamic";

// El médico edita sus propios bloques de atención y sus licencias. Las acciones vuelven a verificar
// que la ficha sea la suya.
export default async function MisHorariosPage() {
  const profile = await requirePermission("horarios.propios");
  const doctorId = profile.doctor_id;
  const d = doctorId ? await getDoctor(doctorId) : null;

  if (!doctorId || !d) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Mis horarios</h1>
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500">
          Tu cuenta todavía no está vinculada a una ficha de médico. Pedile al Presidente que la vincule en Ajustes → Roles de la ONG.
        </p>
      </div>
    );
  }

  async function saveAvailability(blocks: AvailabilityBlock[]) {
    "use server";
    return setDoctorAvailability(doctorId!, blocks);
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
    <div className="max-w-2xl space-y-8">
      <h1 className="text-lg font-semibold">Mis horarios</h1>
      <section className="space-y-3" aria-labelledby="h-sem">
        <h2 id="h-sem" className="text-base font-semibold">Horarios semanales</h2>
        <p className="text-sm text-neutral-600">Los bloques en los que atendés cada día. Los pacientes solo pueden reservar dentro de ellos.</p>
        <AvailabilityEditor initial={d.availability.filter((a) => a.active)} onSave={saveAvailability} />
      </section>
      <section className="space-y-3" aria-labelledby="h-lic">
        <h2 id="h-lic" className="text-base font-semibold">Licencias y ausencias</h2>
        <TimeOffEditor items={d.time_off} onAdd={onAddTimeOff} onRemove={onRemoveTimeOff} />
      </section>
    </div>
  );
}
