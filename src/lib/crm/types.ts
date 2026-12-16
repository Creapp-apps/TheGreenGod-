// Tipos espejo del esquema CRM (supabase/migrations/0003_crm.sql, 0004_inbox.sql).

export const LEAD_STATUSES = [
  "nuevo",
  "handoff",
  "en_seguimiento",
  "fuera",
  "socio",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type HandledBy = "bot" | "human";
