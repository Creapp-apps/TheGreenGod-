// Parte un domicilio de texto libre («Cabildo 430 piso 2 depto B») en los campos del legajo (calle, altura, piso, depto).
// Conservador: si no está claro no adivina y devuelve {} (el texto libre se conserva igual). Lógica pura.

export type AddressParts = { calle?: string; altura?: string; piso?: string; depto?: string };

const NOT_A_STREET_END = /\b(mz|manzana|lote|lt|km|kil[oó]metro|ruta|casa|monoblock|mon)\.?$/i;
const TAIL_PISO = /^(.*?)[,\s]+(?:piso|p\.?)\s*(\w+)(?:\s*,?\s*(?:depto\.?|dpto\.?|dto\.?|departamento)\s*(\w+))?$/i;
const TAIL_DEPTO = /^(.*?)[,\s]+(?:depto\.?|dpto\.?|dto\.?|departamento)\s*(\w+)$/i;

export function splitAddress(text: string | null | undefined): AddressParts {
  let t = (text ?? "").trim().replace(/\s+/g, " ");
  if (!t) return {};
  // Primero se separa el piso / departamento del final (si lo hay); lo que queda tiene que ser «calle número».
  let piso: string | undefined;
  let depto: string | undefined;
  const tp = TAIL_PISO.exec(t);
  if (tp) {
    t = tp[1].trim();
    piso = tp[2];
    depto = tp[3];
  } else {
    const td = TAIL_DEPTO.exec(t);
    if (td) {
      t = td[1].trim();
      depto = td[2];
    }
  }
  const m = /^(.+?)[,\s]+(\d{1,5})$/.exec(t);
  if (!m) return {};
  const calle = m[1].replace(/[,\s]+$/, "");
  // El número tiene que ir separado de la calle («Pasaje1» no es altura) y la calle no puede ser manzana, lote, km…
  if (!calle || NOT_A_STREET_END.test(calle)) return {};
  return { calle, altura: m[2], ...(piso ? { piso } : {}), ...(depto ? { depto } : {}) };
}
