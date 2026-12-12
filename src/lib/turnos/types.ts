export type ApptStatus = 'pendiente_pago' | 'confirmado' | 'atendido' | 'cancelado' | 'ausente'
export type ApptEvent = 'confirmar' | 'atender' | 'ausente' | 'cancelar'

/** `date` presente = rango de un día puntual (pisa el horario semanal de ese día); ausente/null = horario semanal. */
export type Availability = { weekday: number; start_time: string; end_time: string; slot_minutes: number; date?: string | null }
export type TimeOff = { date: string; start_time: string | null; end_time: string | null }
export type ApptSpan = { starts_at: string; ends_at: string; status: ApptStatus }

export type ScheduleMode = "semanal" | "mensual";

/**
 * La agenda del médico rige en UN solo modo: 'semanal' (filas sin fecha) o 'mensual' (filas con fecha).
 * Los datos del otro modo se conservan, pero no se ofrecen a los pacientes.
 */
export function activeAvailability<T extends { date?: string | null }>(rows: T[], mode: string | null | undefined): T[] {
  return mode === "mensual" ? rows.filter((a) => !!a.date) : rows.filter((a) => !a.date);
}
