import type { CaseEvent, CaseStatus } from './types'

const TRANSITIONS: Partial<Record<CaseStatus, Partial<Record<CaseEvent, CaseStatus>>>> = {
  nuevo: { avanzar: 'datos_mi_argentina', rechazar: 'rechazado' },
  datos_mi_argentina: { avanzar: 'vinculacion', rechazar: 'rechazado' },
  vinculacion: { avanzar: 'consulta', rechazar: 'rechazado' },
  consulta: { avanzar: 'cargado', rechazar: 'rechazado' },
  cargado: { avanzar: 'consentimiento', rechazar: 'rechazado' },
  consentimiento: { avanzar: 'en_evaluacion', rechazar: 'rechazado' },
  en_evaluacion: { avanzar: 'aprobado', rechazar: 'rechazado' },
  aprobado: { vencer: 'vencido' },
}

export function nextCaseStatus(current: CaseStatus, event: CaseEvent): CaseStatus {
  const next = TRANSITIONS[current]?.[event]
  if (!next) throw new Error(`Transición inválida: ${current} --${event}-->`)
  return next
}
