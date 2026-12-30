"use server";

import { createHash } from "node:crypto";
import { getOngTenant } from "@/lib/tenant/current";
import { getTenantDb } from "@/lib/tenant/db";
import { tenantHeaderSecret } from "@/lib/tenant/signed-header";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimitWait } from "@/lib/publico/rate-limit";
import { CODE_DAILY_CAP_TENANT, CODE_RESEND_MS, CODE_TTL_MS, checkCode, generateCode, hashCode, isValidCode, isValidDni, normalizeCode, normalizeDni } from "@/lib/paciente/code";
import { codeChannels, deliverPatientCode, type CodeChannel } from "@/lib/paciente/deliver";
import { endPatientSession, startPatientSession } from "@/lib/paciente/session";

// Ingreso del paciente. Las respuestas son iguales exista o no el DNI: no se revela quién es socio.

export type CodeRequestResult = { ok: true; canales: CodeChannel[] } | { ok: false; error: "dni_invalido" | "limite" | "en_tramite" | "error"; /** Segundos hasta poder reintentar (error "limite"). */ retryAfter?: number };
export type LoginResult = { ok: true } | { ok: false; error: "invalido" | "bloqueado" | "limite" | "error"; /** Segundos hasta poder reintentar (error "limite"). */ retryAfter?: number };

const dniKey = (tenantId: string, dni: string) => createHash("sha256").update(`${tenantId}|dni|${dni}|${tenantHeaderSecret()}`).digest("hex");

export async function solicitarCodigo(rawDni: string): Promise<CodeRequestResult> {
  const dni = normalizeDni(rawDni);
  if (!isValidDni(dni)) return { ok: false, error: "dni_invalido" };
  try {
    const tenant = await getOngTenant();
    const codeWait = await rateLimitWait("paciente_codigo", await clientIpHash(), dniKey(tenant.id, dni));
    if (codeWait > 0) return { ok: false, error: "limite", retryAfter: codeWait };
    const dayWait = await rateLimitWait("paciente_codigo_dia", await clientIpHash(), dniKey(tenant.id, dni));
    if (dayWait > 0) return { ok: false, error: "limite", retryAfter: dayWait };
    const db = getTenantDb(tenant.id);
    // Tope global de la ONG, antes de mirar si el DNI existe: así la respuesta no revela quién es socio.
    const { count: sentToday } = await db.from("patient_login_codes").select("id", { count: "exact", head: true }).gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
    if ((sentToday ?? 0) >= CODE_DAILY_CAP_TENANT) {
      console.error("[paciente] tope diario de códigos de la ONG alcanzado");
      return { ok: false, error: "limite", retryAfter: 60 * 60 };
    }
    const { data } = await db.from("members").select("id,status,contact:contacts(phone,email)").eq("dni", dni).eq("status", "activo").maybeSingle();
    const m = data as unknown as { id: string; contact: { phone: string | null; email: string | null } | null } | null;
    if (!m) {
      // Alta en curso (Incorporación): se avisa en vez de simular el envío. Ya pasó el límite de intentos por IP y DNI.
      const { data: pending } = await db.from("members").select("id").eq("dni", dni).in("status", ["en_alta", "en_legajo"]).limit(1);
      if (pending?.length) return { ok: false, error: "en_tramite" };
      // Cualquier otro caso (no es socio o está inactivo): se responde igual que si el código hubiera salido.
      return { ok: true, canales: codeChannels() };
    }
    const { data: last } = await db.from("patient_login_codes").select("created_at").eq("member_id", m.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (last && Date.now() - Date.parse((last as { created_at: string }).created_at) < CODE_RESEND_MS) return { ok: true, canales: codeChannels() };
    const code = generateCode();
    const { error } = await db.from("patient_login_codes").insert({ member_id: m.id, code_hash: hashCode(code, tenant.id, m.id, tenantHeaderSecret()), expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString() });
    if (error) return { ok: false, error: "error" };
    const via = await deliverPatientCode(tenant.id, { phone: m.contact?.phone ?? null, email: m.contact?.email ?? null }, code);
    if (!via.length) console.error("[paciente] no se pudo entregar el código (sin WhatsApp ni email)");
    return { ok: true, canales: codeChannels() };
  } catch (e) {
    console.error("[paciente] solicitarCodigo falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

export async function ingresar(rawDni: string, rawCode: string): Promise<LoginResult> {
  const dni = normalizeDni(rawDni);
  const code = normalizeCode(rawCode);
  if (!isValidDni(dni) || !isValidCode(code)) return { ok: false, error: "invalido" };
  try {
    const tenant = await getOngTenant();
    const loginWait = await rateLimitWait("paciente_ingreso", await clientIpHash());
    if (loginWait > 0) return { ok: false, error: "limite", retryAfter: loginWait };
    const db = getTenantDb(tenant.id);
    const { data } = await db.from("members").select("id").eq("dni", dni).eq("status", "activo").maybeSingle();
    const m = data as { id: string } | null;
    if (!m) return { ok: false, error: "invalido" };
    const { data: row } = await db.from("patient_login_codes").select("id,code_hash,expires_at,used_at,attempts").eq("member_id", m.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const r = row as { id: string; code_hash: string; expires_at: string; used_at: string | null; attempts: number } | null;
    const verdict = checkCode(r, hashCode(code, tenant.id, m.id, tenantHeaderSecret()));
    if (verdict === "ok" && r) {
      // Un solo uso: se marca antes de abrir la sesión (si dos pedidos llegan juntos, solo uno cambia la fila).
      const { data: used } = await db.from("patient_login_codes").update({ used_at: new Date().toISOString() }).eq("id", r.id).is("used_at", null).select("id");
      if (!used?.length) return { ok: false, error: "invalido" };
      await startPatientSession(tenant.id, m.id);
      return { ok: true };
    }
    if (r && !r.used_at) await db.from("patient_login_codes").update({ attempts: r.attempts + 1 }).eq("id", r.id);
    return { ok: false, error: verdict === "bloqueado" ? "bloqueado" : "invalido" };
  } catch (e) {
    console.error("[paciente] ingresar falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

/** Modo de prueba: con PATIENT_CODE_REQUIRED=0 el ingreso es solo con el DNI (sin código). Por defecto el código es obligatorio. */
export async function codigoRequerido(): Promise<boolean> {
  return process.env.PATIENT_CODE_REQUIRED?.trim() !== "0";
}

export async function ingresarSoloDni(rawDni: string): Promise<LoginResult> {
  if (await codigoRequerido()) return { ok: false, error: "invalido" };
  const dni = normalizeDni(rawDni);
  if (!isValidDni(dni)) return { ok: false, error: "invalido" };
  try {
    const tenant = await getOngTenant();
    const loginWait = await rateLimitWait("paciente_ingreso", await clientIpHash());
    if (loginWait > 0) return { ok: false, error: "limite", retryAfter: loginWait };
    const { data } = await getTenantDb(tenant.id).from("members").select("id").eq("dni", dni).eq("status", "activo").maybeSingle();
    const m = data as { id: string } | null;
    if (!m) return { ok: false, error: "invalido" };
    await startPatientSession(tenant.id, m.id);
    return { ok: true };
  } catch (e) {
    console.error("[paciente] ingresarSoloDni falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
}

export async function salir(): Promise<void> {
  await endPatientSession();
}
