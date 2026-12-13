import type { CaseStatus } from './types'

const MESSAGES: Record<CaseStatus, string> = {
  nuevo: 'Recibimos tu solicitud de REPROCANN. Te vamos a ir avisando cada avance.',
  datos_mi_argentina: 'Necesitamos que nos envíes los datos de tu cuenta de Mi Argentina para continuar con el trámite.',
  vinculacion: 'Tu trámite está en la etapa de vinculación. Te vamos a avisar cuando haya novedades.',
  consulta: 'Tu trámite pasó a la etapa de consulta. Te vamos a contactar para coordinar.',
  cargado: 'Tu trámite fue cargado en el sistema. Seguimos con los pasos siguientes.',
  consentimiento: 'Falta un último paso tuyo: aceptar los términos y condiciones en tu cuenta de REPROCANN. Sin eso el trámite no avanza.',
  en_evaluacion: 'Tu trámite está en evaluación. Te avisamos apenas haya una resolución.',
  aprobado: '¡Tu trámite fue aprobado! La vigencia es de 3 años. Te recordaremos cuando se acerque la renovación.',
  vencido: 'Tu autorización venció. Escribinos para iniciar la renovación.',
  rechazado: 'Tu trámite no pudo ser aprobado. Escribinos y te acompañamos con los próximos pasos.',
}

export function caseEventMessage(toStatus: CaseStatus): string {
  return MESSAGES[toStatus]
}

/** Pasos que la persona tiene que hacer ella misma en el sitio del REPROCANN (el equipo no puede hacerlos por ella). */
export const TERMS_STEPS = [
  'Entrá a tu cuenta de REPROCANN con tu CUIL y tu clave.',
  'Andá a «Mis trámites».',
  'Tocá el ojo azul que aparece en tu trámite.',
  'Bajá hasta el final de la pantalla.',
  'Aceptá los términos y condiciones. Es voluntario y es lo que pone en marcha el trámite.',
] as const

export type TermsNoticeKind = 'inicial' | 'recordatorio1' | 'recordatorio2' | 'manual'
/** Marca con que se registra cada aviso en el historial del trámite (`message` del evento). */
export const TERMS_MARK = 'aviso:'

const TERMS_INTRO: Record<TermsNoticeKind, string> = {
  inicial: 'Tu trámite de REPROCANN ya está iniciado, pero NO avanza hasta que vos aceptes los términos y condiciones.',
  recordatorio1: 'Recordatorio: tu trámite de REPROCANN sigue detenido. Falta que aceptes los términos y condiciones.',
  recordatorio2: 'Último recordatorio: tu trámite de REPROCANN sigue detenido hasta que aceptes los términos y condiciones.',
  manual: 'Recordatorio: para que tu trámite de REPROCANN avance tenés que aceptar los términos y condiciones.',
}

export function termsIntro(kind: TermsNoticeKind): string {
  return TERMS_INTRO[kind]
}

/** Texto de WhatsApp: corto, con los pasos numerados y el pedido de confirmar. */
export function termsWhatsAppText(name: string | null, kind: TermsNoticeKind, emailSent = false): string {
  const hi = name ? `Hola ${name.split(' ')[0]}. ` : 'Hola. '
  return `${hi}${termsIntro(kind)}\n\n${TERMS_STEPS.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\nCuando lo hagas, respondé «Listo» por acá así seguimos.${emailSent ? '\n\n📧 Te mandamos también un mail con estos pasos. Si no lo ves en tu bandeja de entrada, revisá SPAM o PROMOCIONES.' : ''}`
}

/** Plantilla de WhatsApp aprobada en Meta para escribir fuera de la ventana de 24 h. Variables: {{1}} nombre, {{2}} nombre de la ONG. */
export const TERMS_TEMPLATE = { name: 'reprocann_terminos_pendientes', language: 'es_AR' } as const
