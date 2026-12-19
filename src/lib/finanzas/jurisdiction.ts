// Jurisdicción (provincia y localidad) de quien compra, y conteo por provincia para el mapa de calor. Lógica pura.
export type ProvinceCode = "CABA" | "BA" | "CT" | "CC" | "CH" | "CB" | "CN" | "ER" | "FM" | "JY" | "LP" | "LR" | "MZ" | "MN" | "NQ" | "RN" | "SA" | "SJ" | "SL" | "SC" | "SF" | "SE" | "TF" | "TM";

export const PROVINCES: readonly { code: ProvinceCode; name: string; aliases?: readonly string[] }[] = [
  { code: "CABA", name: "Ciudad de Buenos Aires", aliases: ["caba", "capital federal", "ciudad autonoma de buenos aires", "c a b a", "ciudad de buenos aires", "capital"] },
  { code: "BA", name: "Buenos Aires", aliases: ["bs as", "bsas", "pcia de buenos aires", "gba", "gran buenos aires"] },
  { code: "CT", name: "Catamarca" },
  { code: "CC", name: "Chaco" },
  { code: "CH", name: "Chubut" },
  { code: "CB", name: "Córdoba" },
  { code: "CN", name: "Corrientes" },
  { code: "ER", name: "Entre Ríos" },
  { code: "FM", name: "Formosa" },
  { code: "JY", name: "Jujuy" },
  { code: "LP", name: "La Pampa" },
  { code: "LR", name: "La Rioja" },
  { code: "MZ", name: "Mendoza" },
  { code: "MN", name: "Misiones" },
  { code: "NQ", name: "Neuquén" },
  { code: "RN", name: "Río Negro" },
  { code: "SA", name: "Salta" },
  { code: "SJ", name: "San Juan" },
  { code: "SL", name: "San Luis" },
  { code: "SC", name: "Santa Cruz" },
  { code: "SF", name: "Santa Fe" },
  { code: "SE", name: "Santiago del Estero" },
  { code: "TF", name: "Tierra del Fuego", aliases: ["tierra del fuego antartida e islas del atlantico sur"] },
  { code: "TM", name: "Tucumán" },
];

const clean = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.,;]/g, " ")
    .replace(/\b(provincia|pcia)\s+de\b/g, " ")
    .replace(/\bpcia\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function buildIndex(): Map<string, ProvinceCode> {
  const index = new Map<string, ProvinceCode>();
  for (const p of PROVINCES) {
    index.set(clean(p.name), p.code);
    for (const a of p.aliases ?? []) index.set(clean(a), p.code);
  }
  return index;
}

export const provinceName = (code: ProvinceCode): string => PROVINCES.find((p) => p.code === code)!.name;

/** «bs as», «Neuquen», «Provincia de Córdoba», «CABA» → código de provincia; null si no se reconoce. */
export function normalizeProvince(raw: string | null | undefined): ProvinceCode | null {
  if (!raw) return null;
  const k = clean(raw);
  if (!k) return null;
  const index = buildIndex();
  return index.get(k) ?? index.get(k.replace(/\bde\b/g, "").replace(/\s+/g, " ").trim()) ?? null;
}

/**
 * Provincia y localidad de una dirección libre («Calle 123, Cipolletti, Río Negro»). Si es el texto de envío de un pedido
 * («nombre · DNI · tel · mail · dirección») se usa solo el último tramo. La provincia se busca de atrás hacia adelante.
 */
export function parseAddressJurisdiction(address: string | null | undefined): { province: ProvinceCode | null; locality: string | null } {
  if (!address) return { province: null, locality: null };
  const last = address.split("·").pop() ?? address;
  const parts = last.split(/,|\s-\s/).map((x) => x.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const code = normalizeProvince(parts[i]);
    if (code) return { province: code, locality: i > 0 ? parts[i - 1].slice(0, 80) : null };
  }
  return { province: null, locality: null };
}

export type ProvinceCount = { code: ProvinceCode | "sin_dato"; count: number; hidden: boolean };

/**
 * Cuenta casos por provincia. Las celdas con menos de `minCount` casos se ocultan (count 0, hidden true): el mapa muestra
 * zonas, no dónde vive cada persona. «sin_dato» reúne lo que no tiene provincia o no se reconoce.
 */
export function aggregateByProvince(rows: readonly { province: string | null }[], minCount = 3): ProvinceCount[] {
  const counts = new Map<ProvinceCode | "sin_dato", number>();
  for (const r of rows) {
    const code = normalizeProvince(r.province) ?? "sin_dato";
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  let hiddenTotal = 0;
  const out: ProvinceCount[] = PROVINCES.map((p) => {
    const n = counts.get(p.code) ?? 0;
    const hidden = n > 0 && n < minCount;
    if (hidden) hiddenTotal += n;
    return { code: p.code, count: hidden ? 0 : n, hidden };
  });
  out.push({ code: "sin_dato", count: (counts.get("sin_dato") ?? 0) + hiddenTotal, hidden: false });
  return out;
}
