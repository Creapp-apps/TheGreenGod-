export type ConvertCta =
  /** `leadId` null: la conversación todavía no tiene solicitud; al enviar se crea (a voluntad del equipo). */
  | { kind: "convert"; leadId: string | null; conversationId: string }
  | { kind: "view"; memberId: string }
  | { kind: "none" };

/** Decide qué botón mostrar en la conversación del inbox. Enviar a Incorporación está siempre disponible mientras no sea socia. */
export function convertCta(conv: {
  id: string;
  lead_id: string | null;
  converted_member_id: string | null;
}): ConvertCta {
  if (conv.converted_member_id) return { kind: "view", memberId: conv.converted_member_id };
  return { kind: "convert", leadId: conv.lead_id, conversationId: conv.id };
}
