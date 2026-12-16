import type { TenantDb } from "@/lib/tenant/db";
import { normalizeDni } from "@/lib/socios/rules";

type Db = Pick<TenantDb, "from">;
type Row = { first_name: string | null; contact: { display_name: string | null; email: string | null; phone: string | null } | null };

const MEMBER = "first_name,contact:contacts(display_name,email,phone)";
const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/**
 * ¿La persona que está sacando turno ya es socia activa de la ONG? Devuelve su nombre de pila tal como está en la base.
 * Privacidad: hace falta que coincidan AL MENOS DOS de los tres datos (DNI, email, teléfono) con la misma persona. Con uno solo no se
 * confirma nada: así no sirve para averiguar quién es socio probando un DNI o un número suelto.
 */
export async function findActiveMember(db: Db, input: { dni?: string | null; email?: string | null; telefono?: string | null }): Promise<{ nombre: string } | null> {
  const dni = input.dni ? normalizeDni(input.dni) : "";
  const email = input.email?.trim().toLowerCase() || "";
  const phone = digits(input.telefono);

  const matches = (r: Row, byDni: boolean) => {
    const c = r.contact;
    const emailOk = !!email && c?.email?.trim().toLowerCase() === email;
    const phoneOk = !!phone && digits(c?.phone) === phone;
    return Number(byDni) + Number(emailOk) + Number(phoneOk) >= 2;
  };
  const nombreDe = (r: Row) => r.first_name?.trim() || r.contact?.display_name?.trim().split(/\s+/)[0] || "";

  if (dni) {
    const { data } = await db.from("members").select(MEMBER).eq("dni", dni).eq("status", "activo").limit(1);
    const r = ((data ?? []) as unknown as Row[])[0];
    if (r && matches(r, true)) return { nombre: nombreDe(r) };
  }
  // Sin DNI coincidente: email y teléfono deben ser de la misma persona.
  if (email && phone) {
    const { data: contacts } = await db.from("contacts").select("id,phone").ilike("email", email);
    const ids = ((contacts ?? []) as { id: string; phone: string | null }[]).filter((c) => digits(c.phone) === phone).map((c) => c.id);
    if (ids.length) {
      const { data } = await db.from("members").select(MEMBER).in("contact_id", ids).eq("status", "activo").limit(1);
      const r = ((data ?? []) as unknown as Row[])[0];
      if (r && matches(r, false)) return { nombre: nombreDe(r) };
    }
  }
  return null;
}
