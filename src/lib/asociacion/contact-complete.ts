// Al firmar, si el contacto ya existía (p. ej. el del chat de WhatsApp, que solo tenía teléfono y un nombre parcial), se
// completan sus datos con los de la solicitud. Nunca se pisa lo que ya estaba cargado. Lógica pura.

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
  if (next && current !== next) {
    const cur = words(current);
    const nw = words(next);
    const generic = GENERIC.has(current.toLowerCase());
    const subset = cur.length > 0 && cur.length < nw.length && cur.every((w) => nw.includes(w));
    const sameWords = cur.length === nw.length && cur.every((w) => nw.includes(w));
    if (generic || subset || sameWords) patch.display_name = next;
  }
  return patch;
}
