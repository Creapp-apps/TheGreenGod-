import type { TenantDb } from "@/lib/tenant/db";
import { contactCompletion, replacedEmail, replacedName, type ContactBasics, type SignedContact } from "./contact-complete";

type Db = Pick<TenantDb, "from">;

/**
 * Un formulario público reusó un contacto que ya existía (mismo email o teléfono): lo que la persona acaba de escribir manda sobre lo
 * viejo (de una prueba, de otra reserva…). Si el contacto ya es socio, no se pisa nada verificado. Mejor esfuerzo: nunca rompe el envío.
 * Devuelve lo que se reemplazó, para dejarlo anotado.
 */
export async function refreshContactFromForm(db: Db, contactId: string, signed: SignedContact): Promise<{ nombreAnterior: string | null; emailAnterior: string | null }> {
  const none = { nombreAnterior: null, emailAnterior: null };
  try {
    const { data: cur } = await db.from("contacts").select("display_name,email,phone").eq("id", contactId).maybeSingle();
    if (!cur) return none;
    const { data: socio } = await db.from("members").select("id").eq("contact_id", contactId).maybeSingle();
    const isMember = Boolean(socio);
    const basics = cur as ContactBasics;
    const patch = contactCompletion(basics, signed, { isMember });
    let nombreAnterior = replacedName(basics, signed);
    let emailAnterior = replacedEmail(basics, signed, { isMember });
    if (Object.keys(patch).length) {
      const { error } = await db.from("contacts").update(patch).eq("id", contactId);
      if (error) {
        // Por ejemplo, el email ya pertenece a otro contacto: al menos se actualiza el nombre.
        emailAnterior = null;
        const { email: _e, phone: _p, ...soloNombre } = patch;
        if (Object.keys(soloNombre).length) await db.from("contacts").update(soloNombre).eq("id", contactId);
      }
    }
    if (isMember) nombreAnterior = null;
    return { nombreAnterior, emailAnterior };
  } catch {
    console.error("[contactos] no se pudo actualizar el contacto con los datos del formulario");
    return none;
  }
}
