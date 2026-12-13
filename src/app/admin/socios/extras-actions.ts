"use server";

import { revalidatePath } from "next/cache";
import { canProfile, requireAnyPermission, type Profile } from "@/lib/auth/roles";
import { scopeDoctorId } from "@/lib/auth/scope";
import { patientContactIds } from "@/lib/auth/patients";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { safeFileName } from "@/lib/org/documents";
import { QuotaError, QUOTA_MESSAGES } from "@/lib/usage/quotas";
import { isDocKind } from "@/lib/socios/legajo";
import {
  MAX_MEMBER_FILES,
  MAX_NOTES,
  MEMBER_FILE_LIMITS,
  cleanNoteText,
  parseFiles,
  parseNotes,
  type MemberFile,
  type MemberNote,
} from "@/lib/socios/member-extras";

// Notas y archivos de la ficha de socio. Leer: quien ve la ficha. Escribir: quien edita socios o el médico (clínica).
const BUCKET = "org-documents" as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { ok: boolean; error?: string };

type Row = { id: string; contact_id: string; notes_log: unknown; files: unknown; updated_at: string };
type Ctx = { profile: Profile; db: TenantDb; canWrite: boolean };

async function ctx(): Promise<Ctx> {
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  return { profile, db: getTenantDb(profile.tenantId), canWrite: canProfile(profile, "socios.editar") || canProfile(profile, "clinica.escribir") };
}

/** La fila del socio, solo si esta sesión puede verlo (el médico, solo sus pacientes). */
async function loadRow(c: Ctx, memberId: string): Promise<Row | null> {
  const scope = scopeDoctorId(c.profile, "socios");
  if (scope === null || !UUID.test(memberId)) return null;
  const { data } = await c.db.from("members").select("id,contact_id,notes_log,files,updated_at").eq("id", memberId).maybeSingle();
  if (!data) return null;
  const row = data as unknown as Row;
  if (scope !== "all" && !(await patientContactIds(c.db, scope)).has(row.contact_id)) return null;
  return row;
}

/**
 * Cambia una de las dos listas con control de concurrencia: la actualización exige que la fila no haya cambiado
 * desde que se leyó (updated_at); si cambió, relee y reintenta. Así dos altas simultáneas no se pisan.
 */
async function mutate(c: Ctx, memberId: string, column: "notes_log" | "files", change: (current: unknown[]) => unknown[] | null): Promise<Result> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await loadRow(c, memberId);
    if (!row) return { ok: false, error: "no_encontrado" };
    const current = Array.isArray(row[column]) ? (row[column] as unknown[]) : [];
    const next = change(current);
    if (next === null) return { ok: false, error: "limite" };
    const { data, error } = await c.db.from("members").update({ [column]: next } as never).eq("id", memberId).eq("updated_at", row.updated_at).select("id");
    if (error) {
      console.error("[socios] mutate falló", error.code);
      return { ok: false, error: "error_guardar" };
    }
    if ((data ?? []).length > 0) {
      revalidatePath(`/admin/socios/${memberId}`);
      return { ok: true };
    }
  }
  return { ok: false, error: "conflicto" };
}

export type MemberExtras = { canWrite: boolean; notes: MemberNote[]; files: MemberFile[]; legacyNote: string | null };

export async function getMemberExtras(memberId: string): Promise<MemberExtras | null> {
  const c = await ctx();
  const row = await loadRow(c, memberId);
  if (!row) return null;
  const { data } = await c.db.from("members").select("notes").eq("id", memberId).maybeSingle();
  return { canWrite: c.canWrite, notes: parseNotes(row.notes_log), files: parseFiles(row.files), legacyNote: (data as { notes: string | null } | null)?.notes ?? null };
}

export async function addMemberNote(memberId: string, text: string): Promise<Result> {
  const c = await ctx();
  if (!c.canWrite) return { ok: false, error: "sin_permiso" };
  const clean = cleanNoteText(text);
  if (!clean) return { ok: false, error: "nota_invalida" };
  const note: MemberNote = { id: crypto.randomUUID(), text: clean, by: c.profile.id, by_name: c.profile.full_name ?? null, at: new Date().toISOString() };
  return mutate(c, memberId, "notes_log", (cur) => (cur.length >= MAX_NOTES ? null : [...cur, note]));
}

export async function deleteMemberNote(memberId: string, noteId: string): Promise<Result> {
  const c = await ctx();
  if (!c.canWrite) return { ok: false, error: "sin_permiso" };
  if (!UUID.test(noteId)) return { ok: false, error: "no_encontrado" };
  return mutate(c, memberId, "notes_log", (cur) => cur.filter((n) => (n as { id?: unknown })?.id !== noteId));
}

const filePath = (tenantId: string, memberId: string, ext: string) => new RegExp(`^${tenantId}/members/${memberId}/[0-9a-f-]{36}\\.${ext}$`);

/**
 * Paso 1 de la subida de un adjunto: valida y devuelve un permiso de subida directa a Storage. El archivo NO pasa por
 * la función (Vercel corta con 413 los pedidos de más de ~4,5 MB). PDF/JPG/PNG/WebP, hasta 10 MB.
 */
export async function prepareMemberFileUpload(input: { member_id: string; mime: string; size: number; kind?: string }): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  const c = await ctx();
  if (!c.canWrite) return { ok: false, error: "sin_permiso" };
  const ext = MEMBER_FILE_LIMITS.types[String(input?.mime ?? "")];
  const size = Number(input?.size);
  if (!ext) return { ok: false, error: "El archivo debe ser PDF, JPG, PNG o WebP." };
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "Elegí un archivo." };
  if (size > MEMBER_FILE_LIMITS.maxBytes) return { ok: false, error: "El archivo pesa más de 10 MB." };
  const row = await loadRow(c, String(input?.member_id ?? ""));
  if (!row) return { ok: false, error: "no_encontrado" };
  if (input?.kind !== undefined && !isDocKind(input.kind)) return { ok: false, error: "Documento inválido." };
  // Un documento del legajo reemplaza al anterior del mismo tipo: no cuenta contra el tope.
  const replaces = input?.kind ? parseFiles(row.files).some((f) => f.kind === input.kind) : false;
  if (!replaces && parseFiles(row.files).length >= MAX_MEMBER_FILES) return { ok: false, error: `Ya hay ${MAX_MEMBER_FILES} archivos en esta ficha. Eliminá alguno para subir otro.` };
  try {
    const up = await getTenantStorage(c.profile.tenantId).createUploadUrl(BUCKET, `members/${row.id}/${crypto.randomUUID()}.${ext}`, size);
    return { ok: true, ...up };
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: QUOTA_MESSAGES[e.code] };
    console.error("[socios] permiso de subida falló");
    return { ok: false, error: "No se pudo subir el archivo." };
  }
}

/** Paso 2: el navegador ya subió el archivo; se verifica que exista, su tamaño real, y se agrega a la ficha. */
export async function confirmMemberFileUpload(input: { member_id: string; path: string; name: string; mime: string; kind?: string }): Promise<Result> {
  const c = await ctx();
  if (!c.canWrite) return { ok: false, error: "sin_permiso" };
  const memberId = String(input?.member_id ?? "");
  const mime = String(input?.mime ?? "");
  const path = String(input?.path ?? "");
  const ext = MEMBER_FILE_LIMITS.types[mime];
  if (!UUID.test(memberId) || !ext || !filePath(c.profile.tenantId, memberId, ext).test(path)) return { ok: false, error: "Archivo inválido." };
  const row = await loadRow(c, memberId);
  if (!row) return { ok: false, error: "no_encontrado" };

  const storage = getTenantStorage(c.profile.tenantId);
  const info = await storage.stat(BUCKET, path).catch(() => null);
  if (!info) return { ok: false, error: "No se pudo subir el archivo." };
  if (info.size <= 0 || info.size > MEMBER_FILE_LIMITS.maxBytes) {
    await storage.remove(BUCKET, [path]).catch(() => {});
    return { ok: false, error: "El archivo pesa más de 10 MB." };
  }
  if (input?.kind !== undefined && !isDocKind(input.kind)) {
    await storage.remove(BUCKET, [path]).catch(() => {});
    return { ok: false, error: "Documento inválido." };
  }
  const kind = input?.kind;
  const entry: MemberFile = { id: crypto.randomUUID(), name: safeFileName(String(input?.name ?? "")), path, mime, size: info.size, by: c.profile.id, at: new Date().toISOString(), ...(kind ? { kind } : {}) };
  const replaced: string[] = [];
  const res = await mutate(c, memberId, "files", (cur) => {
    replaced.length = 0;
    const keep = kind ? cur.filter((f) => ((f as { kind?: unknown })?.kind === kind ? (replaced.push(String((f as { path?: unknown }).path)), false) : true)) : cur;
    return keep.length >= MAX_MEMBER_FILES ? null : [...keep, entry];
  });
  if (!res.ok) {
    await storage.remove(BUCKET, [path]).catch(() => {});
    return { ok: false, error: "No se pudo guardar el archivo." };
  }
  // El documento anterior del mismo tipo ya no está en la ficha: se borra el objeto (getTenantStorage rechaza rutas ajenas).
  if (replaced.length) await storage.remove(BUCKET, replaced).catch(() => {});
  return { ok: true };
}

export async function deleteMemberFile(memberId: string, fileId: string): Promise<Result> {
  const c = await ctx();
  if (!c.canWrite) return { ok: false, error: "sin_permiso" };
  if (!UUID.test(fileId)) return { ok: false, error: "no_encontrado" };
  const row = await loadRow(c, memberId);
  const target = row ? parseFiles(row.files).find((f) => f.id === fileId) : undefined;
  if (!target) return { ok: false, error: "no_encontrado" };
  const res = await mutate(c, memberId, "files", (cur) => cur.filter((f) => (f as { id?: unknown })?.id !== fileId));
  if (!res.ok) return res;
  // El registro ya no existe; si falla el borrado físico solo queda un objeto huérfano. getTenantStorage lanza ante una ruta ajena.
  await getTenantStorage(c.profile.tenantId).remove(BUCKET, [target.path]).catch((e) => console.error("[socios] borrar adjunto falló", e instanceof Error ? e.message : e));
  return { ok: true };
}

/** URL firmada (5 minutos) para abrir un adjunto. */
export async function getMemberFileUrl(memberId: string, fileId: string): Promise<{ ok: boolean; url?: string; error?: string }> {
  const c = await ctx();
  if (!UUID.test(fileId)) return { ok: false, error: "no_encontrado" };
  const row = await loadRow(c, memberId);
  const target = row ? parseFiles(row.files).find((f) => f.id === fileId) : undefined;
  if (!target) return { ok: false, error: "no_encontrado" };
  try {
    return { ok: true, url: await getTenantStorage(c.profile.tenantId).signedUrl(BUCKET, target.path, 300) };
  } catch {
    return { ok: false, error: "No se pudo abrir el archivo." };
  }
}
