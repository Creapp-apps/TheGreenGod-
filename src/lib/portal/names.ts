export type NameCheck =
  | { ok: true; first: string; last: string }
  | { ok: false; field: "first" | "last"; message: string };

const ALLOWED = /^[\p{L}][\p{L} '\u2019.-]*$/u;

function clean(v: string): string {
  return v.normalize("NFC").trim().replace(/\s+/g, " ");
}

function checkOne(v: string, label: string): string | null {
  if (v.length < 2) return `${label} es muy corto.`;
  if (v.length > 60) return `${label} es muy largo.`;
  if (!ALLOWED.test(v)) return `${label} solo puede llevar letras, espacios, apóstrofe y guion.`;
  return null;
}

/** Valida y normaliza Nombre y Apellido del portal. */
export function checkName(first: string, last: string): NameCheck {
  const f = clean(first);
  const l = clean(last);
  const ef = checkOne(f, "El nombre");
  if (ef) return { ok: false, field: "first", message: ef };
  const el = checkOne(l, "El apellido");
  if (el) return { ok: false, field: "last", message: el };
  return { ok: true, first: f, last: l };
}
