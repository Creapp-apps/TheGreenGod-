import type { CaseStatus } from './types'

const MESSAGES: Record<CaseStatus, string> = {
  nuevo: 'Recibimos tu solicitud de REPROCANN. Te vamos a ir avisando cada avance.',
  datos_mi_argentina: 'Necesitamos que nos envíes los datos de tu cuenta de Mi Argentina para continuar con el trámite.',
  vinculacion: 'Tu trámite está en la etapa de vinculación. Te vamos a avisar cuando haya novedades.',
  consulta: 'Tu trámite pasó a la etapa de consulta. Te vamos a contactar para coordinar.',
  cargado: 'Tu trámite fue cargado en el sistema. Seguimos con los pasos siguientes.',
  consentimiento: 'Tu trámite está en la etapa de consentimiento. Te vamos a indicar cómo continuar.',
  en_evaluacion: 'Tu trámite está en evaluación. Te avisamos apenas haya una resolución.',
  aprobado: '¡Tu trámite fue aprobado! La vigencia es de 3 años. Te recordaremos cuando se acerque la renovación.',
  vencido: 'Tu autorización venció. Escribinos para iniciar la renovación.',
  rechazado: 'Tu trámite no pudo ser aprobado. Escribinos y te acompañamos con los próximos pasos.',
}

export function caseEventMessage(toStatus: CaseStatus): string {
  return MESSAGES[toStatus]
}
