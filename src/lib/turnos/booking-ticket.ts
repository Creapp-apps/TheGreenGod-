import { timingSafeEqual } from "node:crypto";
import { hashId } from "@/lib/publico/anti-abuso";

/**
 * Comprobante de que ESTE navegador acaba de reservar ese turno: permite cargar el código de vinculación después de reservar
 * sin tener cuenta. Lo firma el servidor (HMAC con pepper); el navegador no puede fabricarlo ni usarlo con otro turno.
 */
export type BookingTicket = { id: string; sig: string };

const text = (tenantId: string, appointmentId: string) => `linkcode|${tenantId}|${appointmentId}`;

export const signTicket = (tenantId: string, appointmentId: string): BookingTicket => ({ id: appointmentId, sig: hashId(text(tenantId, appointmentId)) });

export function verifyTicket(tenantId: string, t: { id?: unknown; sig?: unknown }): boolean {
  if (typeof t.id !== "string" || typeof t.sig !== "string") return false;
  const a = Buffer.from(hashId(text(tenantId, t.id)));
  const b = Buffer.from(t.sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
