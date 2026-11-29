export type ApptStatus = 'pendiente_pago' | 'confirmado' | 'atendido' | 'cancelado' | 'ausente'
export type ApptEvent = 'confirmar' | 'atender' | 'ausente' | 'cancelar'

export type Availability = { weekday: number; start_time: string; end_time: string; slot_minutes: number }
export type TimeOff = { date: string; start_time: string | null; end_time: string | null }
export type ApptSpan = { starts_at: string; ends_at: string; status: ApptStatus }
