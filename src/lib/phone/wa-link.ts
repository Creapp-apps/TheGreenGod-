import { digitsOnly } from "./ar-phone";

/**
 * Número para `wa.me` (solo dígitos, con país) a partir de cómo esté guardado el teléfono: «+5491167497341»,
 * «1167497341», «011 15 6749-7341», «5491167497341»… Móviles argentinos: 54 + 9 + área + número (sin 0 ni 15).
 * Un «+» de otro país se respeta tal cual. Devuelve null si no se puede armar un número confiable.
 */
export function waNumber(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  let d = digitsOnly(raw).replace(/^00/, "");
  if (!d) return null;
  if (d.startsWith("54")) {
    if (d.length === 13 && d.startsWith("549")) return d;
    if (d.length === 12) return `549${d.slice(2)}`; // le falta el 9 de móvil
    return null;
  }
  if (raw.startsWith("+")) return d.length >= 8 && d.length <= 15 ? d : null; // otro país
  d = d.replace(/^0+/, "");
  // «15» de celular después del código de área (2 a 4 dígitos): 11 15 6749 7341 -> 11 6749 7341
  if (d.length === 12) {
    for (const area of [2, 3, 4]) {
      if (d.slice(area, area + 2) === "15") {
        d = d.slice(0, area) + d.slice(area + 2);
        break;
      }
    }
  }
  return d.length === 10 ? `549${d}` : null;
}

/** Enlace `https://wa.me/…` (con el texto precargado si se pasa). Null si no hay un teléfono utilizable. */
export function waMeUrl(phone: string | null | undefined, text?: string): string | null {
  const n = waNumber(phone);
  if (!n) return null;
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
