"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import {
  deleteDoctor,
  getDoctorDeleteImpact,
  type DoctorDeleteImpact,
} from "@/app/admin/medicos/actions";

const ERRORS: Record<string, string> = {
  confirmacion_invalida: "El nombre no coincide.",
  no_autorizado: "Tu sesión expiró. Volvé a iniciar sesión.",
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function DeleteDoctorDialog({
  doctorId,
  doctorName,
  onClose,
  onDeleted,
}: {
  doctorId: string;
  doctorName: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [impact, setImpact] = useState<DoctorDeleteImpact | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    getDoctorDeleteImpact(doctorId)
      .then((i) => alive && (i ? setImpact(i) : setLoadError(true)))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [doctorId]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !pending) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, pending]);

  const matches = typed === doctorName;
  const totalAppts = impact ? impact.futureAppointments + impact.pastAppointments : 0;

  function confirm() {
    setError(null);
    start(async () => {
      const res = await deleteDoctor(doctorId, typed);
      if (res.ok) onDeleted();
      else setError(ERRORS[res.error ?? ""] ?? "No pudimos eliminar. Probá de nuevo.");
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4"
      onClick={(e) => e.target === e.currentTarget && !pending && onClose()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="del-title"
        className="mt-16 w-full max-w-md space-y-4 rounded-lg bg-white p-5 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-red-600" />
          <div>
            <h2 id="del-title" className="text-base font-semibold">
              Eliminar a {doctorName}
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              Esta acción es permanente y no se puede deshacer.
            </p>
          </div>
        </div>

        {loadError && (
          <p role="alert" className="text-sm text-red-600">
            No pudimos calcular el impacto. Cerrá y probá de nuevo.
          </p>
        )}
        {!impact && !loadError && (
          <p className="flex items-center gap-2 text-sm text-neutral-500">
            <Loader2 className="size-4 animate-spin" /> Calculando impacto…
          </p>
        )}

        {impact && (
          <div className="space-y-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            {totalAppts > 0 ? (
              <p>
                Se eliminarán{" "}
                <strong>{plural(totalAppts, "turno", "turnos")}</strong> de este profesional (
                {plural(impact.futureAppointments, "futuro", "futuros")} y{" "}
                {plural(impact.pastAppointments, "histórico", "históricos")}). Los pacientes con
                turnos futuros no serán avisados.
              </p>
            ) : (
              <p>Este profesional no tiene turnos cargados.</p>
            )}
            {impact.cases > 0 && (
              <p>
                {plural(impact.cases, "expediente quedará", "expedientes quedarán")} sin médico
                asignado (no se borran).
              </p>
            )}
            <p>Si solo querés sacarlo de la agenda, usá &quot;Marcar como inactivo&quot;.</p>
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600">
            Para confirmar, escribí el nombre exacto: <strong>{doctorName}</strong>
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-red-600"
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!impact || !matches || pending}
            className="flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-40"
          >
            {pending && <Loader2 className="size-4 animate-spin" />}
            Eliminar definitivamente
          </button>
        </div>
      </div>
    </div>
  );
}
