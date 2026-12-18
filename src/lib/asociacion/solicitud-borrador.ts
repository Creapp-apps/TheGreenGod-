import { asociacionSchema } from "@/lib/publico/schemas";

// La solicitud de membresía se firma en el paso Documentos, antes de que exista el lead (que se crea recién al firmar la
// declaración jurada). Mientras tanto la firma espera en el borrador del enlace: `sa_firma` (PNG data URL) y `sa_firmada_at`.
export const SA_KEY = "sa_firma";
export const SA_AT_KEY = "sa_firmada_at";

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
