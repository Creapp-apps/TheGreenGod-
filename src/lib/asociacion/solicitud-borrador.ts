import { asociacionSchema } from "@/lib/publico/schemas";

// La solicitud de membresía se firma en el paso Documentos, antes de que exista el lead (que se crea recién al firmar la
// declaración jurada). Mientras tanto la firma espera en el borrador del enlace: `sa_firma` (PNG data URL) y `sa_firmada_at`.
export const SA_KEY = "sa_firma";
export const SA_AT_KEY = "sa_firmada_at";
/** Hash del contenido que se le mostró al firmar (sin la fecha): si después cambian sus datos, la firma ya no corresponde al texto. */
export const SA_HASH_KEY = "sa_hash";

/** La solicitud firmada que espera en el borrador, o null si falta, la firma no es un PNG válido o la fecha no se entiende. */
export function solicitudFromDraft(data: Record<string, string | undefined>): { firma: string; firmadaAt: Date } | null {
  const firma = asociacionSchema.shape.firma.safeParse(data[SA_KEY]);
  if (!firma.success) return null;
  const at = data[SA_AT_KEY];
  const ms = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isNaN(ms) ? null : { firma: firma.data, firmadaAt: new Date(ms) };
}

/** Si al enviar el servidor dice que falta la solicitud (se perdió la firma guardada), la persona tiene que volver al paso Documentos a firmarla de nuevo. */
export const volverADocumentos = (error?: string): boolean => error === "solicitud_pendiente";

/** La acción de firmar respondió sin código de error: el enlace es inválido o venció (no tiene sentido reintentar). */
export const enlaceVencido = (r: { ok: boolean; error?: string }): boolean => !r.ok && !r.error;

const DIA = 24 * 3600_000;
/**
 * Momento de firma que informa el navegador en el formulario web. Solo se usa para poner en el texto el día en que la persona
 * firmó: si no se entiende o está fuera de [48 h atrás, 5 min a futuro], vale la hora del servidor.
 */
export function firmaAltaAtWeb(raw: string | null | undefined, now: Date): Date {
  const ms = typeof raw === "string" ? Date.parse(raw) : NaN;
  return Number.isNaN(ms) || ms < now.getTime() - 2 * DIA || ms > now.getTime() + 5 * 60_000 ? now : new Date(ms);
}
