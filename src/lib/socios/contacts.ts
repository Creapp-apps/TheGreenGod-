import type { TenantDb } from "@/lib/tenant/db";
// Módulo plano (sin "use server"): helpers compartidos por las actions de socios.
import { normalizeDni } from "./rules";
import { composeAddress, parseLegajo } from "./legajo";
import { stampVerificacion } from "./verificacion";

export const CONTACT_KEYS = ["display_name", "phone", "email"] as const;
const MEMBER_INPUT_KEYS = [
  "first_name", "last_name", "dni", "birth_date", "address", "province", "phone", "email", "display_name",
  "fee_amount", "fee_period", "next_due_date", "cultivation_active", "notes", "joined_at", "legajo",
] as const;

/** Solo las columnas de MemberInput: un cuerpo con tenant_id/status/contact_id/source_lead_id no llega a la base. */
/** `by`: quien guarda; queda como autor de las verificaciones del legajo. */
export function pickMemberInput<T extends object>(input: T, by?: string | null): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const k of MEMBER_INPUT_KEYS) if (k in input) out[k] = (input as Record<string, unknown>)[k];
  // joined_at es NOT NULL con default: vacío = sin cambio, nunca null.
  if (!out.joined_at) delete out.joined_at;
  if ("legajo" in out) {
    const legajo = parseLegajo(out.legajo);
    if (legajo.verificacion) {
      const v = stampVerificacion(legajo.verificacion, by?.trim() || "Equipo");
      if (v) legajo.verificacion = v;
      else delete legajo.verificacion;
    }
    out.legajo = legajo;
    // El domicilio desglosado arma el texto de members.address (lo que ya leen la ficha, los documentos y el bot).
    const address = composeAddress(legajo);
    if (address) out.address = address;
  }
  return out as Partial<T>;
}
const PG_UNIQUE_VIOLATION = "23505";

export type PgError = { code?: string; message?: string; details?: string } | null;

/** Mapea un error de insert/update de members a un código de dominio. */
export function memberErrorCode(e: PgError): string {
  if (e?.code !== PG_UNIQUE_VIOLATION) return "error";
  const text = `${e.message ?? ""} ${e.details ?? ""}`;
  if (text.includes("members_dni_uidx") || /\(dni\)/.test(text)) {
    return "dni_duplicado";
  }
  if (text.includes("contact_id")) return "ya_socio";
  return "error";
}

export const quote = (v: string) => `"${v.replace(/(["\\])/g, "\\$1")}"`;

/** Separa el input en campos de contacto y campos de member (dni normalizado). */
export function splitInput(input: Record<string, unknown>) {
  const contact: Record<string, unknown> = {};
  const member: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined) continue;
    if ((CONTACT_KEYS as readonly string[]).includes(k)) {
      // null/vacío/whitespace = sin cambio: no pisar el contacto (rompe el matcheo del inbox)
      if (v === null || (typeof v === "string" && v.trim() === "")) continue;
      contact[k] = typeof v === "string" ? v.trim() : v;
    } else member[k] = k === "dni" ? normalizeDni(String(v)) : v;
  }
  return { contact, member };
}

type Db = Pick<TenantDb, "from">;

/** Reusa un contacto por email/phone o lo crea. */
export async function resolveContactId(
  supabase: Db,
  args: {
    email: string | null;
    phone: string | null;
    display: string;
    extra?: Record<string, unknown>;
  },
): Promise<{ contactId?: string; found?: boolean; error?: string }> {
  const { email, phone, display, extra } = args;
  const conds: string[] = [];
  if (email) conds.push(`email.eq.${quote(email)}`);
  if (phone) conds.push(`phone.eq.${quote(phone)}`);
  if (conds.length) {
    const { data, error } = await supabase
      .from("contacts")
      .select("id")
      .or(conds.join(","))
      .limit(1);
    if (error) return { error: "contacto_error" };
    const id = (data as { id: string }[] | null)?.[0]?.id;
    if (id) return { contactId: id, found: true };
  }
  const { data, error } = await supabase
    .from("contacts")
    .insert({ ...extra, display_name: display, phone, email })
    .select("id")
    .single();
  if (error || !data) return { error: "contacto_error" };
  return { contactId: (data as { id: string }).id, found: false };
}
