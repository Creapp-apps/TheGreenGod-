export const CASE_STATUSES = [
  'nuevo',
  'datos_mi_argentina',
  'vinculacion',
  'consulta',
  'cargado',
  'consentimiento',
  'en_evaluacion',
  'aprobado',
  'vencido',
  'rechazado',
] as const
export type CaseStatus = (typeof CASE_STATUSES)[number]
export type CaseEvent = 'avanzar' | 'rechazar' | 'vencer'

export type ReprocannCase = {
  id: string
  contact_id: string
  member_id: string | null
  doctor_id: string | null
  appointment_id: string | null
  status: CaseStatus
  codigo_vinculacion: string | null
  submitted_at: string | null
  approved_at: string | null
  expires_at: string | null
  credential_url: string | null
  rejection_reason: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type CaseEventRow = {
  id: string
  case_id: string
  type: 'cambio_estado' | 'recordatorio_renovacion'
  from_status: string | null
  to_status: string | null
  scheduled_for: string | null
  channel: string | null
  message: string | null
  status: 'pendiente' | 'enviado' | 'omitido'
  created_at: string
}
