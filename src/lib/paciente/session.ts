import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getOngTenant } from "@/lib/tenant/current";
import { getTenantDb } from "@/lib/tenant/db";
import { tenantHeaderSecret } from "@/lib/tenant/signed-header";

// Sesión del paciente: cookie firmada (sin cuenta de Supabase). Atada a la ONG del Host y con inactividad de 30 min
// (cada acción del paciente la renueva). Solo entra quien sigue siendo socio activo.
export const PATIENT_COOKIE = "tgg_paciente";
const IDLE_MS = 30 * 60 * 1000;

const key = () => createHmac("sha256", tenantHeaderSecret()).update("paciente-sesion").digest();
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function sign(payload: { m: string; t: string; e: number }): string {
  const body = b64(JSON.stringify(payload));
  return `${body}.${b64(createHmac("sha256", key()).update(body).digest())}`;
}

function verify(value: string | undefined): { m: string; t: string; e: number } | null {
  if (!value || value.length > 600) return null;
  const [body, mac, ...rest] = value.split(".");
  if (!body || !mac || rest.length) return null;
  const expected = createHmac("sha256", key()).update(body).digest();
  let given: Buffer;
  try {
    given = Buffer.from(mac, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || b64(given) !== mac || !timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { m?: unknown; t?: unknown; e?: unknown };
    return typeof p.m === "string" && typeof p.t === "string" && typeof p.e === "number" ? { m: p.m, t: p.t, e: p.e } : null;
  } catch {
    return null;
  }
}

/** Abre (o renueva) la sesión: solo desde server actions. */
export async function startPatientSession(tenantId: string, memberId: string): Promise<void> {
  const jar = await cookies();
  jar.set(PATIENT_COOKIE, sign({ m: memberId, t: tenantId, e: Date.now() + IDLE_MS }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: IDLE_MS / 1000,
  });
}

export async function endPatientSession(): Promise<void> {
  (await cookies()).delete(PATIENT_COOKIE);
}

export type PatientSession = { tenantId: string; memberId: string; firstName: string; lastName: string; dni: string; legajo: string | null; phone: string | null; email: string | null; reprocannVence: string | null };

/** El paciente de la sesión (null si no hay, venció, es de otra ONG o ya no es socio activo). No renueva: eso lo hacen las acciones. */
export async function getPatientSession(): Promise<PatientSession | null> {
  const tenant = await getOngTenant();
  const p = verify((await cookies()).get(PATIENT_COOKIE)?.value);
  if (!p || p.t !== tenant.id || p.e <= Date.now()) return null;
  const { data } = await getTenantDb(tenant.id)
    .from("members")
    .select("id,first_name,last_name,dni,status,legajo,contact:contacts(phone,email)")
    .eq("id", p.m)
    .maybeSingle();
  const m = data as unknown as { id: string; first_name: string; last_name: string; dni: string | null; status: string; legajo: unknown; contact: { phone: string | null; email: string | null } | null } | null;
  if (!m || m.status !== "activo") return null;
  const legajo = (m.legajo && typeof m.legajo === "object" ? (m.legajo as Record<string, unknown>) : {}) as Record<string, string | undefined>;
  return {
    tenantId: tenant.id,
    memberId: m.id,
    firstName: m.first_name,
    lastName: m.last_name,
    dni: m.dni ?? "",
    legajo: legajo.numero ?? null,
    phone: m.contact?.phone ?? null,
    email: m.contact?.email ?? null,
    reprocannVence: legajo.vencimiento ?? null,
  };
}

/** Para las acciones del paciente: exige sesión y la renueva (inactividad de 30 min). */
export async function requirePatient(): Promise<PatientSession> {
  const s = await getPatientSession();
  if (!s) throw new Error("sin_sesion");
  await startPatientSession(s.tenantId, s.memberId);
  return s;
}
