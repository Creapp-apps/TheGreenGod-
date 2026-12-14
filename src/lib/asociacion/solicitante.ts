import type { TenantDb } from "@/lib/tenant/db";
// Reconoce a un socio o una solicitud abierta a partir del teléfono (wa_id) de la conversación.
// Nunca se loguea el teléfono ni nombres.

type Db = Pick<TenantDb, "from">;

export type Solicitante = { kind: "socio" | "lead_abierto"; nombre: string | null };

const TAIL = 10;
const MAX_CANDIDATES = 50;

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Quita el "15" de celular entre la característica (2-4 dígitos) y el número local.
 * Solo aplica a 12 dígitos (10 nacionales + "15", tras sacar un 0 inicial); el resultado se compara
 * contra los 10 dígitos esperados, así que otra característica nunca coincide.
 */
function without15(d: string): string[] {
  const n = d.replace(/^0/, "");
  if (n.length !== TAIL + 2) return [];
  return [2, 3, 4].filter((a) => n.slice(a, a + 2) === "15").map((a) => n.slice(0, a) + n.slice(a + 2));
}

/** `contacts.phone` es texto libre: se compara por los últimos 10 dígitos (ignora 549/54/+54, espacios y guiones) o sin el "15" de celular. */
const sameLine = (a: string, b: string) => {
  const d = digits(a);
  return d.slice(-TAIL) === b || without15(d).includes(b);
};

type Candidate = { id: string; display_name: string | null; phone: string | null };

const firstName = (n: string | null) => n?.trim().split(/\s+/)[0] || null;

export async function findApplicantByPhone(db: Db, phone: string): Promise<Solicitante | null> {
  const tail = digits(phone).slice(-TAIL);
  if (tail.length < TAIL) return null;
  try {
    // Pre-filtro tolerante: los 10 dígitos en orden con cualquier separador intermedio; la comparación exacta va en código.
    const pattern = `%${tail.split("").join("%")}%`;
    const { data, error } = await db.from("contacts").select("id, display_name, phone").ilike("phone", pattern).limit(MAX_CANDIDATES);
    if (error) throw new Error("contacts");
    const people = ((data ?? []) as Candidate[]).filter((c) => c.phone && sameLine(c.phone, tail));

    for (const c of people) {
      const { data: m, error: me } = await db.from("members").select("id").eq("contact_id", c.id).neq("status", "en_legajo").limit(1).maybeSingle();
      if (me) throw new Error("members");
      if (m) return { kind: "socio", nombre: firstName(c.display_name) };
    }
    for (const c of people) {
      const { data: l, error: le } = await db
        .from("leads")
        .select("id")
        .eq("contact_id", c.id)
        .eq("channel_source", "asociacion") // los leads de turnos o del formulario web no son una solicitud de asociación
        .neq("status", "fuera")
        .limit(1)
        .maybeSingle();
      if (le) throw new Error("leads");
      if (l) return { kind: "lead_abierto", nombre: firstName(c.display_name) };
    }
    return null;
  } catch (e) {
    console.error("[solicitante] consulta fallida", e instanceof Error ? e.message : "error");
    return null;
  }
}
