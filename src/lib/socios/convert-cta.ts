export type ConvertCta =
  | { kind: "convert"; leadId: string }
  | { kind: "view"; memberId: string }
  | { kind: "none" };

/** Decide qué botón mostrar en la conversación del inbox. */
export function convertCta(conv: {
  lead_id: string | null;
  converted_member_id: string | null;
}): ConvertCta {
  if (!conv.lead_id) return { kind: "none" };
  if (conv.converted_member_id) {
    return { kind: "view", memberId: conv.converted_member_id };
  }
  return { kind: "convert", leadId: conv.lead_id };
}
