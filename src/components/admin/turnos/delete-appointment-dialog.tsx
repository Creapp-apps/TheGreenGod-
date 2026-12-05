"use client";

import { useState, useTransition } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { deleteAppointment } from "@/app/admin/turnos/actions";
import { errorMessage } from "./helpers";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";

export function DeleteAppointmentDialog({
  id,
  summary,
  onClose,
  onDeleted,
}: {
  id: string;
  summary: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function confirm(close: (after?: unknown) => void) {
    setError(null);
    start(async () => {
      const res = await deleteAppointment(id);
      if (res.ok) close(onDeleted);
      else setError(errorMessage(res.error));
    });
  }

  return (
    <AnimatedModal onClose={onClose} label="Eliminar turno" role="alertdialog" busy={pending}>
      {(close) => (
      <div className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-red-600" aria-hidden="true" />
          <div>
            <h2 id="del-appt-title" className="text-base font-semibold">Eliminar turno</h2>
            <p className="mt-1 text-sm text-neutral-600">{summary}</p>
          </div>
        </div>
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          Es permanente y no se puede deshacer. Si solo querés liberar el horario y conservar el registro, usá “Cancelar”.
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50">
            Volver
          </button>
          <button type="button" onClick={() => confirm(close)} disabled={pending} className="flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60">
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Eliminar definitivamente
          </button>
        </div>
      </div>
      )}
    </AnimatedModal>
  );
}
