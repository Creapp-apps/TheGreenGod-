// Plantillas de mensaje de WhatsApp de la ONG: textos institucionales ya armados que el staff envía con un toque (el botón abre WhatsApp
// con el texto cargado; no pasa por la API de Meta). Se guardan por ONG en business_settings, así cada una tiene los suyos.

export const WA_PLANTILLAS_KEY = "whatsapp_plantillas";

export type Plantilla = { id: string; titulo: string; texto: string };

/** Plantillas guardadas, en orden. Descarta las que no tienen título o texto; sin id, se lo arma del lugar. */
export function parsePlantillas(value: unknown): Plantilla[] {
  if (!Array.isArray(value)) return [];
  const out: Plantilla[] = [];
  value.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return;
    const r = raw as Record<string, unknown>;
    const titulo = typeof r.titulo === "string" ? r.titulo.trim() : "";
    const texto = typeof r.texto === "string" ? r.texto.trim() : "";
    if (!titulo || !texto) return;
    out.push({ id: typeof r.id === "string" && r.id ? r.id : `p${i + 1}`, titulo, texto });
  });
  return out;
}

export const primerNombre = (nombre: string | null | undefined): string => (nombre ?? "").trim().split(/\s+/)[0] ?? "";

/** Reemplaza [NOMBRE] por el primer nombre de la persona. Sin nombre, quita el marcador y el espacio que lo precedía. */
export function renderPlantilla(texto: string, nombre: string | null | undefined): string {
  const n = primerNombre(nombre);
  return n ? texto.replace(/\[nombre\]/gi, n) : texto.replace(/\s*\[nombre\]/gi, "");
}
