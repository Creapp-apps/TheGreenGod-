// Al firmar, si el contacto ya existía (p. ej. el del chat de WhatsApp, que solo tenía teléfono y un nombre parcial), se
// completan sus datos con los de la solicitud. Lo que la persona acaba de escribir y firmar bajo juramento (nombre, email, teléfono)
// manda sobre lo viejo (p. ej. de una prueba o de otra reserva con el mismo teléfono): nunca se levantan datos de una carga anterior.
// Única excepción: si el contacto ya es socio, sus datos verificados NO se pisan desde un formulario público. Lógica pura.

export type ContactBasics = { display_name: string | null; email: string | null; phone: string | null };
export type SignedContact = { display: string; email: string | null; phone: string | null };

const GENERIC = new Set(["", "contacto", "sin nombre"]);
const words = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter(Boolean);

/** Campos del contacto que conviene completar con lo firmado (objeto vacío si no hay nada que completar). */
export function contactCompletion(existing: ContactBasics, signed: SignedContact, opts: { isMember?: boolean } = {}): Partial<ContactBasics> {
  const patch: Partial<ContactBasics> = {};
  const em = signed.email?.trim();
  const ph = signed.phone?.trim();
  if (opts.isMember) {
    // Socio: solo se completa lo que falta.
    if (!existing.email?.trim() && em) patch.email = em;
    if (!existing.phone?.trim() && ph) patch.phone = ph;
    return patch;
  }
  if (em && em.toLowerCase() !== (existing.email ?? "").trim().toLowerCase()) patch.email = em;
  if (ph && ph !== (existing.phone ?? "").trim()) patch.phone = ph;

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

/** Email que tenía el contacto y que el firmado reemplaza (para avisarlo al equipo). null si no cambió o no había. */
export function replacedEmail(existing: ContactBasics, signed: SignedContact, opts: { isMember?: boolean } = {}): string | null {
  const cur = (existing.email ?? "").trim();
  const next = (signed.email ?? "").trim();
  if (opts.isMember || !cur || !next || cur.toLowerCase() === next.toLowerCase()) return null;
  return cur;
}
