import Link from "next/link";
import { notFound } from "next/navigation";
import {
  addTimeOff,
  getDoctor,
  removeTimeOff,
  setDoctorActive,
  setDoctorAvailability,
  setDoctorDateRanges,
  setDoctorScheduleMode,
  type ScheduleModeValue,
  type DateRange,
  updateDoctor,
  type AvailabilityBlock,
  type DoctorInput,
  type TimeOffInput,
} from "../actions";
import { DoctorForm } from "@/components/admin/medicos/doctor-form";
import { ScheduleEditor } from "@/components/admin/medicos/schedule-editor";
import { TimeOffEditor } from "@/components/admin/medicos/time-off-editor";
import { ActiveBadge } from "@/components/admin/medicos/doctors-table";
import { DoctorAvatar } from "@/components/admin/medicos/doctor-avatar";
import { DoctorTabs } from "@/components/admin/medicos/doctor-tabs";
import { DeleteDoctorButton } from "@/components/admin/medicos/delete-doctor-button";
import { canProfile, requirePermission } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

export default async function MedicoDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requirePermission("medicos.ver");
  const canManage = canProfile(profile, "medicos.gestionar");
  const { id } = await params;
  const d = await getDoctor(id);
  if (!d) notFound();

  async function onSubmit(values: DoctorInput) {
    "use server";
    return updateDoctor(id, values);
  }
  async function toggleActive() {
    "use server";
    await setDoctorActive(id, !d!.active);
  }
  async function onSetMode(mode: ScheduleModeValue) {
    "use server";
    return setDoctorScheduleMode(id, mode);
  }
  async function saveDate(date: string, ranges: DateRange[]) {
    "use server";
    return setDoctorDateRanges(id, date, ranges);
  }
  async function saveAvailability(blocks: AvailabilityBlock[]) {
    "use server";
    return setDoctorAvailability(id, blocks);
  }
  async function onAddTimeOff(t: TimeOffInput) {
    "use server";
    return addTimeOff(id, t);
  }
  async function onRemoveTimeOff(timeOffId: string) {
    "use server";
    return removeTimeOff(timeOffId);
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Link href="/admin/medicos" className="text-sm text-neutral-500 hover:underline">
        ← Médicos
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <DoctorAvatar url={d.avatar_url} name={d.full_name} className="size-12 text-sm" />
          <h1 className="text-lg font-semibold">{d.full_name}</h1>
          <ActiveBadge active={d.active} />
        </div>
        {canManage && (
        <div className="flex items-center gap-2">
          <form action={toggleActive}>
            <button
              type="submit"
              className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
            >
              {d.active ? "Marcar como inactivo" : "Marcar como activo"}
            </button>
          </form>
          <DeleteDoctorButton id={d.id} name={d.full_name} />
        </div>
        )}
      </div>

      <DoctorTabs
        datos={
          !canManage ? (
            <dl className="grid gap-3 rounded-md border border-neutral-200 p-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-neutral-500">Matrícula</dt><dd>{d.matricula ?? "—"}</dd></div>
              <div><dt className="text-xs text-neutral-500">REFEPS</dt><dd>{d.refeps ?? "—"}</dd></div>
              <div><dt className="text-xs text-neutral-500">Especialidad</dt><dd>{d.especialidad ?? "—"}</dd></div>
            </dl>
          ) : (
          <DoctorForm
            mode="edicion"
            doctorId={d.id}
            avatarUrl={d.avatar_url}
            onSubmit={onSubmit}
            defaultValues={{
              full_name: d.full_name,
              matricula: d.matricula,
              refeps: d.refeps,
              especialidad: d.especialidad,
              fee_amount: d.fee_amount,
              notes: d.notes,
            }}
          />
          )
        }
        horarios={
          <ScheduleEditor availability={d.availability} onSaveWeekly={saveAvailability} onSaveDate={saveDate} onSetMode={onSetMode} mode={d.schedule_mode} />
        }
        licencias={
          <TimeOffEditor items={d.time_off} onAdd={onAddTimeOff} onRemove={onRemoveTimeOff} />
        }
      />
    </div>
  );
}
