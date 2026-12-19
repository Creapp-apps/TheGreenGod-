import { createHash, randomInt, timingSafeEqual } from "node:crypto";

// Código de ingreso del paciente: 6 dígitos de un solo uso. Lógica pura (sin base de datos).
export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
/** Un nuevo código por paciente como mucho cada tanto: corta el spam de mensajes a un teléfono. */
export const CODE_RESEND_MS = 5 * 60 * 1000;

/** Tope de códigos que salen por día en toda la ONG (cada uno es un mensaje pago de WhatsApp): frena el spam contra muchos DNI. */
export const CODE_DAILY_CAP_TENANT = 150;

export const normalizeDni = (raw: string): string => String(raw ?? "").replace(/\D/g, "");
export const isValidDni = (dni: string): boolean => /^\d{7,8}$/.test(dni);
export const normalizeCode = (raw: string): string => String(raw ?? "").replace(/\D/g, "");
export const isValidCode = (code: string): boolean => /^\d{6}$/.test(code);

export const generateCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** Solo se guarda el hash, atado a la persona y a la ONG (el mismo código en otra cuenta da otro hash). */
export const hashCode = (code: string, tenantId: string, memberId: string, pepper: string): string =>
  createHash("sha256").update(`${tenantId}|${memberId}|${code}|${pepper}`).digest("hex");

export function codesMatch(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export type CodeRow = { code_hash: string; expires_at: string; used_at: string | null; attempts: number };

/** Resultado de comparar lo tipeado con el último código vigente. Nunca dice cuál de los motivos falló al paciente. */
export function checkCode(row: CodeRow | null, typedHash: string, now = Date.now()): "ok" | "invalido" | "bloqueado" {
  if (!row || row.used_at || Date.parse(row.expires_at) <= now) return "invalido";
  if (row.attempts >= CODE_MAX_ATTEMPTS) return "bloqueado";
  return codesMatch(row.code_hash, typedHash) ? "ok" : "invalido";
}
