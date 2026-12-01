// Borrador de asociación -> datos validados con el mismo esquema que la página de firma.
// Módulo plano: lo comparten el bot (antes del resumen y del link) y la firma por link.
import { asociacionDatosSchema, type AsociacionDatosInput } from "@/lib/publico/schemas";

/** `null` si el borrador está incompleto o algún dato no pasa `asociacionDatosSchema`. */
export function draftToAsociacionDatos(data: Record<string, string>): AsociacionDatosInput | null {
  const parsed = asociacionDatosSchema.safeParse({ ...data, edad: Number(data.edad), consentimiento: true });
  return parsed.success ? parsed.data : null;
}
