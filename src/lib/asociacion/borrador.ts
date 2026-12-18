import type { TenantDb } from "@/lib/tenant/db";
// Borradores de asociación y link de firma de un solo uso.
// Solo se guarda el hash SHA-256 del token; el token nunca se loguea.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { normalizeDni } from "@/lib/socios/rules";
import { appendLog, type DjEvento } from "./dj-estado";

type Db = Pick<TenantDb, "from">;
type Draft = Record<string, string>;

const TABLE = "asociacion_borradores";
const TOKEN_TTL_MS = 48 * 3600_000;
const WINDOW_MS = 3600_000;
const MAX_LINKS = 3;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

// Código de ingreso (6 dígitos) del link generado por el equipo: se guarda solo su hash, atado al token.
const MAX_CODE_ATTEMPTS = 5;
const hashCode = (token: string, code: string) => createHash("sha256").update(`${hashToken(token)}:${code}`).digest("hex");
const codeMatches = (token: string, code: string | undefined, stored: string): boolean => {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  const a = Buffer.from(hashCode(token, code), "hex");
  const b = Buffer.from(stored, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
};

async function getRow(db: Db, conversationId: string) {
  const { data, error } = await db
    .from(TABLE)
    .select("*")
    .eq("conversation_id", conversationId)
    .maybeSingle();
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
  return data as {
    data: Draft | null;
    used_at: string | null;
    links_issued: number | null;
    links_window_start: string | null;
    link_log?: unknown;
  } | null;
}

/**
 * Actualiza el enlace y suma un evento al historial. Los campos del registro (link_*) viven en la migración 0077: si todavía
 * no está aplicada (42703 / PGRST204) se guarda igual lo esencial, sin historial.
 */
/** Columna inexistente: 42703 en Postgres, PGRST204 cuando lo informa PostgREST (la migración todavía no está aplicada). */
const missingColumn = (e: unknown): boolean => {
  const c = (e as { code?: string } | null)?.code;
  return c === "42703" || c === "PGRST204";
};

async function updateRow(db: Db, conversationId: string, core: Record<string, unknown>, extra: Record<string, unknown>) {
  const { error } = await db.from(TABLE).update({ ...core, ...extra } as never).eq("conversation_id", conversationId);
  if (error && missingColumn(error)) return db.from(TABLE).update(core as never).eq("conversation_id", conversationId);
  return { error };
}

type TokenRow = { conversation_id: string; data: Draft | null; used_at: string | null; expires_at: string | null; code_hash: string | null; code_attempts: number | null };

async function rowByToken(db: Db, token: string): Promise<TokenRow | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const { data } = await db.from(TABLE).select("*").eq("token_hash", hashToken(token)).maybeSingle();
  return (data as unknown as TokenRow | null) ?? null;
}

const live = (row: TokenRow | null, now: Date): row is TokenRow =>
  !!row && !row.used_at && !!row.expires_at && now.getTime() < new Date(row.expires_at).getTime();

/** ¿El link es válido y pide código de ingreso? (no revela nada más). */
export async function tokenAccess(db: Db, token: string, now: Date = new Date()): Promise<{ valid: boolean; needsCode: boolean }> {
  const row = await rowByToken(db, token);
  return live(row, now) ? { valid: true, needsCode: !!row.code_hash } : { valid: false, needsCode: false };
}

/**
 * Verifica el código de ingreso. Cada error suma un intento; al quinto el link se anula (hay que generar otro).
 * Sin código en el link siempre es true.
 */
export async function verifyAccessCode(db: Db, token: string, code: string, now: Date = new Date()): Promise<"ok" | "incorrecto" | "bloqueado"> {
  const row = await rowByToken(db, token);
  if (!live(row, now)) return "bloqueado";
  if (!row.code_hash) return "ok";
  if ((row.code_attempts ?? 0) >= MAX_CODE_ATTEMPTS) return "bloqueado";
  if (codeMatches(token, code, row.code_hash)) return "ok";
  const attempts = (row.code_attempts ?? 0) + 1;
  if (attempts >= MAX_CODE_ATTEMPTS) {
    const cur = await getRow(db, row.conversation_id).catch(() => null);
    await updateRow(db, row.conversation_id, { code_attempts: attempts, token_hash: null, code_hash: null }, { link_secret: null, link_log: appendLog(cur?.link_log, { e: "bloqueado", at: now.toISOString() }) });
  } else {
    await db.from(TABLE).update({ code_attempts: attempts }).eq("conversation_id", row.conversation_id);
  }
  return attempts >= MAX_CODE_ATTEMPTS ? "bloqueado" : "incorrecto";
}

export async function readDraft(db: Db, conversationId: string): Promise<Draft> {
  return (await getRow(db, conversationId))?.data ?? {};
}

export async function saveDraftField(
  db: Db,
  conversationId: string,
  field: string,
  value: string,
): Promise<void> {
  return saveDraftFields(db, conversationId, { [field]: value });
}

/** Guarda varios campos del borrador en UNA sola escritura (nunca quedan a medias). */
export async function saveDraftFields(
  db: Db,
  conversationId: string,
  fields: Record<string, string>,
): Promise<void> {
  const row = await getRow(db, conversationId);
  if (!row) {
    const { error } = await db
      .from(TABLE)
      .insert({ conversation_id: conversationId, data: { ...fields } });
    if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
    return;
  }
  const reset = row.used_at
    ? { used_at: null, token_hash: null, expires_at: null }
    : {};
  const base = row.used_at ? {} : (row.data ?? {});
  const { error } = await db
    .from(TABLE)
    .update({ ...reset, data: { ...base, ...fields } })
    .eq("conversation_id", conversationId);
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
}

export async function createSigningToken(
  db: Db,
  conversationId: string,
  now: Date = new Date(),
  /** `withCode`: el link pide un código de ingreso de 6 dígitos (se devuelve una sola vez; en la base queda su hash). */
  opts: { withCode?: boolean; by?: string | null } = {},
): Promise<
  { ok: true; token: string; expiresAt: Date; code?: string } | { ok: false; error: "demasiados_links" }
> {
  const row = await getRow(db, conversationId);
  const start = row?.links_window_start ? new Date(row.links_window_start) : null;
  const inWindow = start !== null && now.getTime() - start.getTime() < WINDOW_MS;
  const issued = inWindow ? (row?.links_issued ?? 0) : 0;
  if (issued >= MAX_LINKS) return { ok: false, error: "demasiados_links" };

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
  const code = opts.withCode ? String(randomInt(0, 1_000_000)).padStart(6, "0") : undefined;
  const patch = {
    code_hash: code ? hashCode(token, code) : null,
    code_attempts: 0,
    token_hash: hashToken(token),
    expires_at: expiresAt.toISOString(),
    used_at: null,
    links_issued: issued + 1,
    links_window_start: (inWindow ? start! : now).toISOString(),
  };
  // Registro (migración 0077): cuándo se generó, quién y el historial. Un enlace nuevo anula el anterior y limpia la baja previa.
  const entry: DjEvento = { e: "generado", at: now.toISOString(), by: opts.by ?? null, exp: expiresAt.toISOString() };
  const extra = { link_issued_at: now.toISOString(), link_revoked_at: null, link_secret: null, link_log: appendLog(row?.link_log, entry) };
  let error: { message?: string } | null;
  if (row) ({ error } = await updateRow(db, conversationId, patch, extra));
  else {
    ({ error } = await db.from(TABLE).insert({ conversation_id: conversationId, data: {}, ...patch, ...extra } as never));
    if (error && missingColumn(error)) ({ error } = await db.from(TABLE).insert({ conversation_id: conversationId, data: {}, ...patch } as never));
  }
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
  return { ok: true, token, expiresAt, ...(code ? { code } : {}) };
}

export async function loadDraftByToken(
  db: Db,
  token: string,
  now: Date = new Date(),
  /** Código de ingreso: obligatorio si el link lo pide (si no coincide, es como un link inválido). */
  code?: string,
): Promise<{ conversationId: string; data: Draft } | null> {
  const row = await rowByToken(db, token);
  if (!live(row, now)) return null;
  if (row.code_hash && !codeMatches(token, code, row.code_hash)) return null;
  return { conversationId: row.conversation_id, data: (row.data ?? {}) as unknown as Draft };
}

/**
 * Reclama el token de forma atómica: un único UPDATE condicional marca used_at.
 * Solo una llamada concurrente obtiene el borrador; el resto recibe null.
 */
export async function claimDraft(
  db: Db,
  token: string,
  now: Date = new Date(),
  code?: string,
): Promise<{ conversationId: string; data: Draft } | null> {
  const pre = await rowByToken(db, token);
  if (!live(pre, now)) return null;
  if (pre.code_hash && !codeMatches(token, code, pre.code_hash)) return null;
  const { data: row, error } = await db
    .from(TABLE)
    .update({ used_at: now.toISOString() })
    .eq("token_hash", hashToken(token))
    .is("used_at", null)
    .gt("expires_at", now.toISOString())
    .select("conversation_id, data")
    .maybeSingle();
  if (error || !row) return null;
  return { conversationId: row.conversation_id, data: (row.data ?? {}) as unknown as Draft };
}

/** Deshace un claim cuando el lead NO se creó (el link sigue usable). */
export async function releaseDraft(db: Db, conversationId: string): Promise<void> {
  const { error } = await db.from(TABLE).update({ used_at: null }).eq("conversation_id", conversationId);
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
}

export async function consumeDraft(db: Db, conversationId: string): Promise<void> {
  const cur = await getRow(db, conversationId).catch(() => null);
  const at = new Date().toISOString();
  const { error } = await updateRow(db, conversationId, { data: {}, token_hash: null, used_at: at }, { link_secret: null, link_log: appendLog(cur?.link_log, { e: "firmada", at }) });
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
}

/**
 * Da de baja el enlace vigente: deja de servir aunque no haya vencido. Devuelve false si no había un enlace activo.
 * El historial conserva quién y cuándo.
 */
export async function revokeSigningLink(db: Db, conversationId: string, by: string | null, now: Date = new Date()): Promise<boolean> {
  const row = await getRow(db, conversationId);
  const { data: active } = await db.from(TABLE).select("token_hash,used_at").eq("conversation_id", conversationId).maybeSingle();
  const a = active as { token_hash: string | null; used_at: string | null } | null;
  if (!row || !a?.token_hash || a.used_at) return false;
  const { error } = await updateRow(db, conversationId, { token_hash: null, code_hash: null }, {
    link_revoked_at: now.toISOString(),
    link_secret: null,
    link_log: appendLog(row.link_log, { e: "dado_de_baja", at: now.toISOString(), by }),
  });
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
  return true;
}

export async function findExistingApplicant(
  db: Db,
  dni: string,
): Promise<"socio" | "lead_abierto" | null> {
  const d = normalizeDni(dni);
  if (!d) return null;
  const { data: m } = await db.from("members").select("id").eq("dni", d).neq("status", "en_legajo").limit(1).maybeSingle();
  if (m) return "socio";
  // leads.dni es texto libre: puede venir con puntos o espacios.
  const groups = d.replace(/\B(?=(\d{3})+$)/g, "|");
  const variants = [d, groups.replace(/\|/g, "."), groups.replace(/\|/g, " ")];
  const { data: l } = await db
    .from("leads")
    .select("id")
    .in("dni", variants)
    .neq("status", "fuera")
    .limit(1)
    .maybeSingle();
  return l ? "lead_abierto" : null;
}
