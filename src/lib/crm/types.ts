// Tipos espejo del esquema CRM (supabase/migrations/0003_crm.sql, 0004_inbox.sql).

export const LEAD_CLASSIFICATIONS = [
  "calificado",
  "falta_requisito",
  "fuera",
  "consulta",
] as const;
export type LeadClassification = (typeof LEAD_CLASSIFICATIONS)[number];

export const LEAD_STATUSES = [
  "nuevo",
  "calificando",
  "calificado",
  "handoff",
  "en_seguimiento",
  "fuera",
  "socio",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type HandledBy = "bot" | "human";

export type LeadEvent =
  | "calificar" // arranca/retoma la calificación
  | "calificado" // cumple requisitos
  | "falta_requisito" // le falta algo: queda en seguimiento
  | "handoff" // pasa a una persona
  | "seguimiento" // se retoma más adelante
  | "convertir" // se vuelve socio
  | "descartar"; // queda fuera

const TRANSITIONS: Record<LeadStatus, Partial<Record<LeadEvent, LeadStatus>>> = {
  nuevo: { calificar: "calificando", descartar: "fuera" },
  calificando: {
    calificado: "calificado",
    falta_requisito: "en_seguimiento",
    descartar: "fuera",
  },
  calificado: { handoff: "handoff", seguimiento: "en_seguimiento", descartar: "fuera" },
  handoff: { convertir: "socio", seguimiento: "en_seguimiento", descartar: "fuera" },
  en_seguimiento: { calificar: "calificando", handoff: "handoff", descartar: "fuera" },
  fuera: {},
  socio: {},
};

// Nota: el BOT es la autoridad de su propio flujo y setea leads.status directo
// (src/lib/bot/runner.ts); esta función es para edición/validación manual desde el panel.
export function nextLeadStatus(current: LeadStatus, event: LeadEvent): LeadStatus {
  const next = TRANSITIONS[current][event];
  if (!next) {
    throw new Error(`Transición inválida: ${current} --${event}-->`);
  }
  return next;
}
