import type { TenantDb } from "@/lib/tenant/db";
// Borradores de asociación y link de firma de un solo uso.
// Solo se guarda el hash SHA-256 del token; el token nunca se loguea.
import { createHash, randomBytes } from "node:crypto";
import { normalizeDni } from "@/lib/socios/rules";

type Db = Pick<TenantDb, "from">;
type Draft = Record<string, string>;

const TABLE = "asociacion_borradores";
const TOKEN_TTL_MS = 48 * 3600_000;
const WINDOW_MS = 3600_000;
const MAX_LINKS = 3;

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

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
  } | null;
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
  const row = await getRow(db, conversationId);
  if (!row) {
    const { error } = await db
      .from(TABLE)
      .insert({ conversation_id: conversationId, data: { [field]: value } });
    if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
    return;
  }
  const reset = row.used_at
    ? { used_at: null, token_hash: null, expires_at: null }
    : {};
  const base = row.used_at ? {} : (row.data ?? {});
  const { error } = await db
    .from(TABLE)
    .update({ ...reset, data: { ...base, [field]: value } })
    .eq("conversation_id", conversationId);
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
}

export async function createSigningToken(
  db: Db,
  conversationId: string,
  now: Date = new Date(),
): Promise<
  { ok: true; token: string; expiresAt: Date } | { ok: false; error: "demasiados_links" }
> {
  const row = await getRow(db, conversationId);
  const start = row?.links_window_start ? new Date(row.links_window_start) : null;
  const inWindow = start !== null && now.getTime() - start.getTime() < WINDOW_MS;
  const issued = inWindow ? (row?.links_issued ?? 0) : 0;
  if (issued >= MAX_LINKS) return { ok: false, error: "demasiados_links" };

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
  const patch = {
    token_hash: hashToken(token),
    expires_at: expiresAt.toISOString(),
    used_at: null,
    links_issued: issued + 1,
    links_window_start: (inWindow ? start! : now).toISOString(),
  };
  const q = row
    ? db.from(TABLE).update(patch).eq("conversation_id", conversationId)
    : db.from(TABLE).insert({ conversation_id: conversationId, data: {}, ...patch });
  const { error } = await q;
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
  return { ok: true, token, expiresAt };
}

export async function loadDraftByToken(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<{ conversationId: string; data: Draft } | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const { data: row } = await db
    .from(TABLE)
    .select("*")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (!row || row.used_at || !row.expires_at) return null;
  if (now.getTime() >= new Date(row.expires_at).getTime()) return null;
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
): Promise<{ conversationId: string; data: Draft } | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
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
  const { error } = await db
    .from(TABLE)
    .update({ data: {}, token_hash: null, used_at: new Date().toISOString() })
    .eq("conversation_id", conversationId);
  if (error) throw new Error(`borrador: ${error.message ?? "error"}`);
}

export async function findExistingApplicant(
  db: Db,
  dni: string,
): Promise<"socio" | "lead_abierto" | null> {
  const d = normalizeDni(dni);
  if (!d) return null;
  const { data: m } = await db.from("members").select("id").eq("dni", d).limit(1).maybeSingle();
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
