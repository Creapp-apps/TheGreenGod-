// Notas y archivos adjuntos de la ficha de socio (columnas members.notes_log y members.files, migración 0063).

export type MemberNote = { id: string; text: string; by: string | null; by_name: string | null; at: string };
export type MemberFile = { id: string; name: string; path: string; mime: string; size: number; by: string | null; at: string; /** Documento del legajo (dni_frente, credencial…); sin valor = adjunto común. */ kind?: string };

export const NOTE_MAX_CHARS = 2000;
export const MAX_NOTES = 200;
export const MAX_MEMBER_FILES = 50;
export const MEMBER_FILE_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  types: { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>,
} as const;

const isStr = (v: unknown): v is string => typeof v === "string";

/** Lee el jsonb sin confiar en su forma: descarta lo que no cumple y ordena de la más nueva a la más vieja. */
export function parseNotes(v: unknown): MemberNote[] {
  if (!Array.isArray(v)) return [];
  const out: MemberNote[] = [];
  for (const n of v) {
    if (!n || typeof n !== "object") continue;
    const r = n as Record<string, unknown>;
    if (!isStr(r.id) || !isStr(r.text) || !isStr(r.at)) continue;
    out.push({ id: r.id, text: r.text, by: isStr(r.by) ? r.by : null, by_name: isStr(r.by_name) ? r.by_name : null, at: r.at });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export function parseFiles(v: unknown): MemberFile[] {
  if (!Array.isArray(v)) return [];
  const out: MemberFile[] = [];
  for (const f of v) {
    if (!f || typeof f !== "object") continue;
    const r = f as Record<string, unknown>;
    if (!isStr(r.id) || !isStr(r.name) || !isStr(r.path) || !isStr(r.mime) || typeof r.size !== "number" || !isStr(r.at)) continue;
    out.push({ id: r.id, name: r.name, path: r.path, mime: r.mime, size: r.size, by: isStr(r.by) ? r.by : null, at: r.at, ...(isStr(r.kind) ? { kind: r.kind } : {}) });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** Texto de una nota listo para guardar, o null si queda vacío o se pasa del tope. */
export function cleanNoteText(raw: unknown): string | null {
  if (!isStr(raw)) return null;
  const t = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  return t.length === 0 || t.length > NOTE_MAX_CHARS ? null : t;
}
