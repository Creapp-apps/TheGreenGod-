/** Normaliza un DNI a solo dígitos (saca puntos, espacios y cualquier separador). */
export function normalizeDni(raw: string): string {
  return raw.replace(/\D/g, "");
}

/** Un lead se puede convertir a socio salvo que ya tenga socio asociado. */
export function canConvertLead(lead: {
  status: string;
  converted_member_id: string | null;
}): boolean {
  return lead.converted_member_id === null;
}
