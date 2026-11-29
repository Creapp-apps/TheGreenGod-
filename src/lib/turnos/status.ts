import type { ApptEvent, ApptStatus } from './types'

const TRANSITIONS: Partial<Record<ApptStatus, Partial<Record<ApptEvent, ApptStatus>>>> = {
  pendiente_pago: { confirmar: 'confirmado', cancelar: 'cancelado' },
  confirmado: { atender: 'atendido', ausente: 'ausente', cancelar: 'cancelado' },
}

export function nextApptStatus(current: ApptStatus, event: ApptEvent): ApptStatus {
  const next = TRANSITIONS[current]?.[event]
  if (!next) throw new Error(`Transición inválida: ${current} --${event}-->`)
  return next
}
