// Reconoce a un socio o una solicitud abierta a partir del teléfono (wa_id) de la conversación.
// Nunca se loguea el teléfono ni nombres.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

export type Solicitante = { kind: "socio" | "lead_abierto"; nombre: string | null };

const TAIL = 10;
const MAX_CANDIDATES = 50;

const digits = (s: string) => s.replace(/\D/g, "");

/** `contacts.phone` es texto libre: se compara por los últimos 10 dígitos (ignora 549/54/+54, espacios y guiones). */
const sameLine = (a: string, b: string) => digits(a).slice(-TAIL) === b;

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
      const { data: m, error: me } = await db.from("members").select("id").eq("contact_id", c.id).limit(1).maybeSingle();
      if (me) throw new Error("members");
      if (m) return { kind: "socio", nombre: firstName(c.display_name) };
    }
    for (const c of people) {
      const { data: l, error: le } = await db
        .from("leads")
        .select("id")
        .eq("contact_id", c.id)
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
