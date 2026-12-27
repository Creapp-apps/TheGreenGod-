/** Nombre provisorio de una persona cargada a mano mientras todavía no se leyó su DNI (el tablero ya lo trata como «sin nombre»). */
export const NOMBRE_PENDIENTE = "Sin nombre";

export const esNombrePendiente = (n: string | null | undefined): boolean => !n || !n.trim() || n.trim().toLowerCase() === NOMBRE_PENDIENTE.toLowerCase();

/** «THOMÁS nahuel» → «Thomás Nahuel» (solo palabras todo en mayúscula o todo en minúscula). */
export const nombreDesdeDni = (nombres?: string, apellido?: string): string | null => {
  const t = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim().replace(/\S+/g, (w) => (w === w.toLowerCase() || w === w.toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w));
  const n = t(nombres);
  const a = t(apellido);
  return n && a ? `${n} ${a}`.slice(0, 120) : null;
};
