"use server";

import { createHash, timingSafeEqual } from "node:crypto";
import { requestTenantDb } from "@/lib/tenant/request-db";
import type { TenantDb } from "@/lib/tenant/db";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimitWait } from "@/lib/publico/rate-limit";
import { asociacionSchema } from "@/lib/publico/schemas";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { buildSolicitudAlta, saPlainText } from "@/lib/asociacion/solicitud-alta";
import { insertSolicitudFirma } from "@/lib/asociacion/solicitud-firma";
import { openSolicitudLink } from "@/lib/asociacion/solicitud-link";
import { loadOrg, toPatient } from "@/lib/asociacion/submit";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { draftFromLead } from "@/lib/incorporacion/lead-draft";
import { REQUEST_LEAD_COLUMNS_BASE, type RequestLeadRow } from "@/lib/incorporacion/request-data";

// Firma de la nota de solicitud de membresía de un lead que ya existe, desde un enlace privado con código de ingreso
// (ver solicitud-link.ts). Nunca se loguea el token, el código, la firma ni el texto. Todo fallo del enlace es indistinguible.

type Db = TenantDb;
type Result = { ok: boolean; error?: string; retryAfter?: number };

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const sameCode = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Tope de ráfagas por IP (lecturas) y, para cada intento de código, por IP y por enlace. > 0 = segundos de espera. */
async function gate(token?: string): Promise<number> {
  const ip = await clientIpHash();
  const base = await rateLimitWait("asociacion_firma", ip);
  if (base > 0 || !token) return base;
  return rateLimitWait("linkcode", ip, sha(token));
}

async function load(db: Db, token: string) {
  const link = openSolicitudLink(db.tenantId, token);
  if (!link) return null;
  const { data } = await db.from("leads").select(REQUEST_LEAD_COLUMNS_BASE).eq("id", link.leadId).maybeSingle();
  if (!data) return null;
  const { data: firmada } = await db.from("lead_firmas").select("id").eq("lead_id", link.leadId).eq("kind", "solicitud_alta").maybeSingle();
  return { link, lead: data as unknown as RequestLeadRow, firmada: !!firmada };
}

async function buildDoc(db: Db, lead: RequestLeadRow): Promise<DjDocument | null> {
  const datos = draftToAsociacionDatos(draftFromLead({}, lead));
  if (!datos) return null;
  const built = buildSolicitudAlta(toPatient(datos), await loadOrg(db), new Date());
  return built.ok ? built.doc : null;
}

/** Estado del enlace sin mostrar nada de la persona hasta que ponga el código. */
export async function solicitudPageData(token: string): Promise<{ state: "limited"; retryAfter: number } | { state: "invalid" } | { state: "firmada" } | { state: "ok" }> {
  const wait = await gate();
  if (wait > 0) return { state: "limited", retryAfter: wait };
  const r = await load(await requestTenantDb(), token);
  if (!r) return { state: "invalid" };
  return r.firmada ? { state: "firmada" } : { state: "ok" };
}

export async function unlockSolicitud(token: string, code: string): Promise<{ ok: true; doc: DjDocument } | { ok: false; error: "codigo_incorrecto" | "no_disponible" | "demasiados_intentos"; retryAfter?: number }> {
  const wait = await gate(token);
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  const db = await requestTenantDb();
  const r = await load(db, token);
  if (!r || r.firmada) return { ok: false, error: "no_disponible" };
  if (!sameCode(r.link.code, typeof code === "string" ? code.trim() : "")) return { ok: false, error: "codigo_incorrecto" };
  const doc = await buildDoc(db, r.lead);
  return doc ? { ok: true, doc } : { ok: false, error: "no_disponible" };
}

export async function signSolicitud(token: string, code: string, firma: string): Promise<Result> {
  const wait = await gate(token);
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  const f = asociacionSchema.shape.firma.safeParse(firma);
  if (!f.success) return { ok: false, error: "datos_invalidos" };
  const db = await requestTenantDb();
  const r = await load(db, token);
  if (!r || r.firmada || !sameCode(r.link.code, typeof code === "string" ? code.trim() : "")) return { ok: false };
  const doc = await buildDoc(db, r.lead);
  if (!doc) return { ok: false, error: "documento_no_disponible" };
  const saved = await insertSolicitudFirma(db, { leadId: r.link.leadId, texto: saPlainText(doc), firma: f.data, version: doc.version, firmadaAt: new Date() });
  return saved.ok ? { ok: true } : { ok: false, error: "error" };
}
