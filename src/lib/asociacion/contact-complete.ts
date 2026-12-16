// Al firmar, si el contacto ya existía (p. ej. el del chat de WhatsApp, que solo tenía teléfono y un nombre parcial), se
// completan sus datos con los de la solicitud. El email y el teléfono ya cargados no se pisan, pero el nombre sí: lo que la persona
// firmó bajo juramento manda sobre un nombre viejo (p. ej. de una prueba o de otra reserva con el mismo email). Lógica pura.

export type ContactBasics = { display_name: string | null; email: string | null; phone: string | null };
export type SignedContact = { display: string; email: string | null; phone: string | null };

const GENERIC = new Set(["", "contacto", "sin nombre"]);
const words = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter(Boolean);

/** Campos del contacto que conviene completar con lo firmado (objeto vacío si no hay nada que completar). */
export function contactCompletion(existing: ContactBasics, signed: SignedContact): Partial<ContactBasics> {
  const patch: Partial<ContactBasics> = {};
  if (!existing.email?.trim() && signed.email?.trim()) patch.email = signed.email.trim();
  if (!existing.phone?.trim() && signed.phone?.trim()) patch.phone = signed.phone.trim();

  const current = (existing.display_name ?? "").trim();
  const next = signed.display.trim();
  if (next && current !== next) patch.display_name = next;
  return patch;
}

/** Nombre que tenía el contacto y que el nombre firmado reemplaza por completo (otra persona, no una versión más completa). null si no hay nada que avisar. */
export function replacedName(existing: ContactBasics, signed: SignedContact): string | null {
  const current = (existing.display_name ?? "").trim();
  const next = signed.display.trim();
  if (!current || !next || current === next || GENERIC.has(current.toLowerCase())) return null;
  const cur = words(current);
  const nw = words(next);
  const subset = cur.length < nw.length && cur.every((w) => nw.includes(w));
  const sameWords = cur.length === nw.length && cur.every((w) => nw.includes(w));
  return subset || sameWords ? null : current;
}
