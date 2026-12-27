"use server";

import { createHash, timingSafeEqual } from "node:crypto";
import { requestTenantDb } from "@/lib/tenant/request-db";
import type { TenantDb } from "@/lib/tenant/db";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimitWait } from "@/lib/publico/rate-limit";
import { asociacionSchema } from "@/lib/publico/schemas";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { buildDeclaracionJurada, djPlainText, type DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { openSolicitudLink } from "@/lib/asociacion/solicitud-link";
import { loadOrg, toPatient } from "@/lib/asociacion/submit";
import { draftFromLead } from "@/lib/incorporacion/lead-draft";
import { REQUEST_LEAD_COLUMNS_BASE, type RequestLeadRow } from "@/lib/incorporacion/request-data";
import { notifyPush } from "@/lib/push/send";

// Firma de la declaración jurada de un lead que ya existe (cargado a mano por el equipo), desde un enlace privado con código de
// ingreso: mismo mecanismo que la solicitud (solicitud-link.ts) pero con su propia clave, y sin chat de por medio. Guarda lo firmado en
// las columnas dj_* del lead, igual que la firma del bot. Nunca se loguea el token, el código, la firma ni el texto.

type Db = TenantDb;
type Result = { ok: boolean; error?: string; retryAfter?: number };

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const sameCode = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function gate(token?: string): Promise<number> {
  const ip = await clientIpHash();
  const base = await rateLimitWait("asociacion_firma", ip);
  if (base > 0 || !token) return base;
  return rateLimitWait("linkcode", ip, sha(token));
}

async function load(db: Db, token: string) {
  const link = openSolicitudLink(db.tenantId, token, new Date(), "dj_lead_link");
  if (!link) return null;
  const { data } = await db.from("leads").select(REQUEST_LEAD_COLUMNS_BASE).eq("id", link.leadId).maybeSingle();
  if (!data) return null;
  const lead = data as unknown as RequestLeadRow;
  return { link, lead, firmada: !!lead.dj_firmada_at };
}

async function buildDoc(db: Db, lead: RequestLeadRow, at: Date): Promise<DjDocument | null> {
  const datos = draftToAsociacionDatos(draftFromLead({}, lead));
  if (!datos) return null;
  const built = buildDeclaracionJurada(toPatient(datos), await loadOrg(db), at);
  return built.ok ? built.doc : null;
}

/** Estado del enlace sin mostrar nada de la persona hasta que ponga el código. */
export async function declaracionPageData(token: string): Promise<{ state: "limited"; retryAfter: number } | { state: "invalid" } | { state: "firmada" } | { state: "ok" }> {
  const wait = await gate();
  if (wait > 0) return { state: "limited", retryAfter: wait };
  const r = await load(await requestTenantDb(), token);
  if (!r) return { state: "invalid" };
  return r.firmada ? { state: "firmada" } : { state: "ok" };
}

export async function unlockDeclaracion(token: string, code: string): Promise<{ ok: true; doc: DjDocument } | { ok: false; error: "codigo_incorrecto" | "no_disponible" | "demasiados_intentos"; retryAfter?: number }> {
  const wait = await gate(token);
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  const db = await requestTenantDb();
  const r = await load(db, token);
  if (!r || r.firmada) return { ok: false, error: "no_disponible" };
  if (!sameCode(r.link.code, typeof code === "string" ? code.trim() : "")) return { ok: false, error: "codigo_incorrecto" };
  const doc = await buildDoc(db, r.lead, new Date());
  return doc ? { ok: true, doc } : { ok: false, error: "no_disponible" };
}

export async function signDeclaracion(token: string, code: string, firma: string): Promise<Result> {
  const wait = await gate(token);
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  const f = asociacionSchema.shape.firma.safeParse(firma);
  if (!f.success) return { ok: false, error: "datos_invalidos" };
  const db = await requestTenantDb();
  const r = await load(db, token);
  if (!r || r.firmada || !sameCode(r.link.code, typeof code === "string" ? code.trim() : "")) return { ok: false };
  const signedAt = new Date();
  const doc = await buildDoc(db, r.lead, signedAt);
  if (!doc) return { ok: false, error: "documento_no_disponible" };
  const texto = djPlainText(doc);
  // Solo si sigue sin firmar (dos pestañas a la vez): la primera firma gana y queda intacta.
  const { data: saved, error } = await db
    .from("leads")
    .update({
      dj_firma: f.data,
      dj_firmada_at: signedAt.toISOString(),
      dj_version: doc.version,
      dj_texto: texto,
      dj_hash: createHash("sha256").update(texto).update(f.data).digest("hex"),
    } as never)
    .eq("id", r.link.leadId)
    .is("dj_firmada_at", null)
    .select("id");
  if (error || !saved || (Array.isArray(saved) && saved.length === 0)) {
    if (error) console.error("[asociacion] no se pudo guardar la declaración jurada del lead", { leadId: r.link.leadId });
    return { ok: false, error: error ? "error" : undefined };
  }
  if (db.tenantId) {
    await notifyPush(db.tenantId, "firma", {
      title: "Declaración jurada firmada",
      body: `${r.lead.contacts?.display_name ?? "Una persona"} ha firmado la declaración jurada.`,
      url: "/admin/incorporacion",
      tag: `dj-${r.link.leadId.slice(0, 12)}`,
    }).catch(() => undefined);
  }
  return { ok: true };
}
