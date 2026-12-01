// Validadores puros de los datos que el bot pide por WhatsApp.
// Los `error` se le muestran tal cual al paciente: voseo, amables, sin jerga.

import { asociacionDatosSchema } from "@/lib/publico/schemas";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

const NOMBRE_MAX = 80;
const EDAD_MAX = 110;

const NOMBRE_COMPLETO_FALTA =
  "Necesitamos tu nombre y apellido juntos. Escribilo completo, por ejemplo: *María Pérez*.";
const NOMBRE_COMPLETO_CARACTERES =
  "Tu nombre solo puede tener letras, guiones y apóstrofes, sin números ni símbolos. ¿Me lo escribís de nuevo?";
const NOMBRE_COMPLETO_LARGO =
  "Tu nombre es demasiado largo: el nombre y el apellido pueden tener hasta 80 caracteres cada uno. ¿Me lo escribís de nuevo, más corto?";
// Letras (con tildes, ñ, ü), apóstrofes y guiones.
const PALABRA_NOMBRE = /^[\p{L}\p{M}'-]+$/u;

/** Partículas de apellidos compuestos (comparadas sin tildes ni mayúsculas). */
const PARTICULAS_APELLIDO = new Set([
  "de", "del", "la", "las", "los", "y", "e", "van", "von", "da", "das", "do", "dos", "di", "du",
  "san", "santa", "le", "mac", "mc", "der", "den", "ter",
]);
const esParticula = (w: string) =>
  PARTICULAS_APELLIDO.has(w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());

/** Nombre completo en un solo texto: apellido = última palabra (con sus partículas, ej. «de la Vega»), nombre = el resto. */
export function parseNombreCompleto(s: string): Result<{ nombre: string; apellido: string }> {
  const limpio = s
    .normalize("NFC")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[´ʼ’]/g, "'")
    .trim()
    // Punto/coma final: se ignora, salvo que sea una inicial («Ana P.»), que se rechaza más abajo.
    .replace(/(\p{L}{2})\s*[.,]+$/u, "$1")
    .trim()
    .replace(/\s+/g, " ");
  const palabras = limpio.split(" ").filter(Boolean);
  if (palabras.length < 2) return fail(NOMBRE_COMPLETO_FALTA);
  if (!palabras.every((w) => PALABRA_NOMBRE.test(w) && /\p{L}/u.test(w))) return fail(NOMBRE_COMPLETO_CARACTERES);
  let corte = palabras.length - 1;
  while (corte > 0 && esParticula(palabras[corte - 1])) corte -= 1;
  // El nombre conserva al menos una palabra; si no, solo la última es el apellido.
  if (corte === 0) corte = palabras.length - 1;
  const nombre = palabras.slice(0, corte).join(" ");
  const apellido = palabras.slice(corte).join(" ");
  if (nombre.length > NOMBRE_MAX || apellido.length > NOMBRE_MAX) return fail(NOMBRE_COMPLETO_LARGO);
  return ok({ nombre, apellido });
}

const FECHA_ERROR =
  "No pude entender esa fecha. Escribila como DD/MM/AAAA, por ejemplo 15/03/1990.";

export function parseFechaNacimiento(
  s: string,
  now: Date = new Date(),
): Result<{ iso: string; edad: number }> {
  const t = s.trim();
  let d: number, m: number, y: number;
  let mt = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (mt) {
    [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  } else {
    mt = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t);
    if (!mt) return fail(FECHA_ERROR);
    d = Number(mt[1]);
    m = Number(mt[2]);
    y = Number(mt[3]);
    if (mt[3].length === 2) {
      // Pivote: siglo 2000 salvo que la fecha quede en el futuro.
      y = 2000 + y;
      if (cmp(y, m, d, now) > 0) y -= 100;
    }
  }

  // Fecha imposible (31/02, mes 13, etc.).
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return fail(FECHA_ERROR);
  }
  if (cmp(y, m, d, now) > 0) {
    return fail("Esa fecha todavía no llegó. Revisala y escribila como DD/MM/AAAA.");
  }

  let edad = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) edad -= 1;
  if (edad > EDAD_MAX) return fail(FECHA_ERROR);

  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return ok({ iso, edad });
}

// Compara y/m/d contra la fecha de `now` (>0 si y/m/d es posterior).
function cmp(y: number, m: number, d: number, now: Date): number {
  return (
    y * 10000 + m * 100 + d - (now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate())
  );
}

export function parseDni(s: string): Result<string> {
  const v = s.replace(/[.\s]/g, "");
  if (!/^\d{7,8}$/.test(v)) {
    return fail("El DNI tiene 7 u 8 números, sin letras. ¿Me lo pasás de nuevo?");
  }
  return ok(v);
}

export function parseEmail(s: string): Result<string> {
  const v = s.trim().toLowerCase();
  // Mismo esquema que la página de firma: un email que el bot acepta nunca lo rechaza la web.
  if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) || !asociacionDatosSchema.shape.email.safeParse(v).success) {
    return fail("Ese email no parece válido. Escribilo así: nombre@ejemplo.com");
  }
  return ok(v);
}

export function parseTelefono(s: string): Result<string> {
  const v = s.replace(/[\s()+-]/g, "");
  if (!/^\d{8,15}$/.test(v)) {
    return fail("Ese teléfono no parece válido. Escribilo con código de área, solo números.");
  }
  return ok(v);
}

export function parseCodigoVinculacion(s: string): Result<string> {
  const v = s.trim();
  if (!/^[A-Za-z0-9]{13}$/.test(v)) {
    return fail("El código de vinculación tiene 13 caracteres, entre letras y números. Revisalo y mandámelo de nuevo.");
  }
  return ok(v);
}

export function parseNumeroTramite(s: string): Result<string> {
  const v = s.trim();
  if (!/^\d{6}$/.test(v)) {
    return fail("El número de trámite tiene 6 dígitos. Revisalo y mandámelo de nuevo.");
  }
  return ok(v);
}

export function parseTexto(s: string, max: number, etiqueta: string): Result<string> {
  const v = s.trim();
  if (!v) return fail(`Necesito tu ${etiqueta}. ¿Me lo escribís?`);
  if (v.length > max) {
    return fail(`El texto de ${etiqueta} es muy largo (máximo ${max} caracteres). ¿Podés resumirlo un poco?`);
  }
  return ok(v);
}
