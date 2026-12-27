import "server-only";
import { randomBytes, randomInt } from "node:crypto";
import { decryptSecrets, encryptSecrets } from "@/lib/crypto/integration-secrets";

// Enlace para firmar la nota de solicitud de membresía de un lead que ya existe (los que se anotaron antes de que la solicitud
// fuera obligatoria). No guarda nada en la base: el token es el lead, el vencimiento y el código de ingreso cifrados (AES-GCM, atados a
// la ONG). Un enlace sirve hasta que vence o hasta que la solicitud queda firmada (lead_firmas es único por lead y tipo).
const TTL_MS = 48 * 3600_000;

export type SolicitudLink = { token: string; code: string; expiresAt: Date };

/** Qué documento se firma con el enlace: la nota de solicitud o la declaración jurada de un lead existente (cada uno con su propia clave de cifrado). */
export type LeadLinkScope = "solicitud_link" | "dj_lead_link";

export function createSolicitudLink(tenantId: string, leadId: string, now: Date = new Date(), scope: LeadLinkScope = "solicitud_link"): SolicitudLink {
  const expiresAt = new Date(now.getTime() + TTL_MS);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { bytes, keyVersion } = encryptSecrets(tenantId, scope, { l: leadId, e: String(expiresAt.getTime()), c: code, n: randomBytes(8).toString("hex") });
  return { token: `${keyVersion}.${bytes.toString("base64url")}`, code, expiresAt };
}

/** El lead y el código de un enlace válido y vigente de esta ONG; null si es de otra ONG, está alterado, malformado o venció. */
export function openSolicitudLink(tenantId: string, token: string, now: Date = new Date(), scope: LeadLinkScope = "solicitud_link"): { leadId: string; code: string; expiresAt: Date } | null {
  const m = /^(\d{1,4})\.([A-Za-z0-9_-]{20,400})$/.exec(typeof token === "string" ? token : "");
  if (!m) return null;
  try {
    const s = decryptSecrets(tenantId, scope, Buffer.from(m[2], "base64url"), Number(m[1]));
    const exp = Number(s.e);
    if (!s.l || !s.c || !Number.isFinite(exp) || exp <= now.getTime()) return null;
    return { leadId: s.l, code: s.c, expiresAt: new Date(exp) };
  } catch {
    return null;
  }
}

/** Mensaje que el equipo le manda a la persona con el enlace privado y el código de ingreso. */
export function solicitudMensaje(args: { nombre: string; url: string; code: string; horas: number }): string {
  const first = args.nombre.trim().split(/\s+/)[0] || "";
  return [
    `Hola${first ? ` ${first}` : ""}! Para completar tu legajo necesitamos que firmes tu *solicitud de asociación a la ONG*. Este es tu enlace *privado* para firmarla online:`,
    args.url,
    "",
    `🔑 Tu código de ingreso es *${args.code}*. Te lo pide al abrir el enlace.`,
    "",
    `El enlace vence en ${args.horas} horas. No lo compartas con nadie.`,
  ].join("\n");
}
