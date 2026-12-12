"use client";

import { useState, useTransition } from "react";
import type { AvailabilityBlock, AvailabilityRow, DateRange, ScheduleModeValue } from "@/app/admin/medicos/actions";
import { Segmented } from "@/components/admin/ui/segmented";
import { AvailabilityEditor } from "./availability-editor";
import { MonthAvailabilityEditor } from "./month-availability-editor";

type Result = Promise<{ ok: boolean; error?: string }>;
type Props = {
  availability: AvailabilityRow[];
  mode: ScheduleModeValue;
  onSaveWeekly: (blocks: AvailabilityBlock[]) => Result;
  onSaveDate: (date: string, ranges: DateRange[]) => Result;
  onSetMode: (mode: ScheduleModeValue) => Result;
};

const COPY: Record<ScheduleModeValue, string> = {
  semanal: "Los pacientes reservan según tu horario semanal fijo. Lo que cargaste en «Mes a medida» se conserva, pero no se ofrece.",
  mensual: "Los pacientes reservan solo en los días y rangos que cargaste en el calendario. Los días sin rangos no tienen turnos. Tu horario semanal se conserva, pero no se ofrece.",
};

/** Dos formas EXCLUYENTES de armar la agenda: semanal fija o mes a medida. Solo rige la elegida; la otra se conserva. */
export function ScheduleEditor({ availability, mode: initialMode, onSaveWeekly, onSaveDate, onSetMode }: Props) {
  const active = availability.filter((a) => a.active);
  const weekly = active.filter((a) => !a.date);
  const dated = active.filter((a): a is AvailabilityRow & { date: string } => !!a.date);
  const [mode, setMode] = useState<ScheduleModeValue>(initialMode);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function change(next: string) {
    const prev = mode;
    const value = next as ScheduleModeValue;
    if (value === prev) return;
    setMode(value);
    setError(null);
    start(async () => {
      const res = await onSetMode(value);
      if (!res.ok) {
        setMode(prev);
        setError("No pudimos cambiar el modo. Probá de nuevo.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-medium text-neutral-600">Modo de agenda activo</p>
        <Segmented
          aria-label="Modo de agenda activo"
          value={mode}
          onChange={change}
          options={[
            { value: "semanal", label: "Semanal fija" },
            { value: "mensual", label: "Mes a medida" },
          ]}
        />
        <p className={`text-sm text-neutral-600 ${pending ? "opacity-60" : ""}`}>{COPY[mode]}</p>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
      <div hidden={mode !== "semanal"}>
        <AvailabilityEditor initial={weekly} onSave={onSaveWeekly} />
      </div>
      <div hidden={mode !== "mensual"}>
        <MonthAvailabilityEditor initial={dated} weekly={weekly} onSaveDate={onSaveDate} />
      </div>
    </div>
  );
}
