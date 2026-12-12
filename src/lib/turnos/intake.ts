import { isValidArPhone } from "@/lib/phone/ar-phone";

// Ficha de historia clínica / solicitud REPROCANN que completa la persona antes de reservar. Es declarativa: para sumar o
// cambiar una pregunta se edita SECTIONS; el formulario público, la validación del servidor y la vista del médico salen de acá.
// Los valores son siempre texto. Datos de salud (Ley 25.326): solo se guardan junto al turno, nunca se registran en logs.

export type FieldKind = "text" | "email" | "dni" | "phone" | "tel" | "date" | "number" | "radio";

export type Field = {
  id: string;
  label: string;
  help?: string;
  kind: FieldKind;
  required: boolean;
  max?: number;
  /** radio: opciones fijas; con `other` se agrega «Otro» con texto libre. */
  options?: string[];
  other?: boolean;
  /** number: rango y unidad. */
  min?: number;
  maxValue?: number;
  unit?: string;
  autoComplete?: string;
  placeholder?: string;
};

export type Section = { id: string; title: string; intro: string; fields: Field[] };

export const SECTIONS: Section[] = [
  {
    id: "datos",
    title: "Tus datos",
    intro: "Completalos igual que figuran en tu DNI. Así evitamos demoras en el trámite.",
    fields: [
      { id: "nombre", label: "Nombre/s y apellido/s", help: "Completos, como figuran en el DNI.", kind: "text", required: true, max: 120, autoComplete: "name" },
      { id: "dni", label: "DNI", help: "Solo números, sin puntos.", kind: "dni", required: true },
      { id: "whatsapp", label: "WhatsApp", help: "El número donde te contactamos. Código de área sin 0 y número sin 15.", kind: "phone", required: true },
      { id: "sexo", label: "Sexo", help: "Como figura en el DNI.", kind: "radio", required: true, options: ["Femenino", "Masculino"], other: true, max: 40 },
      { id: "nacimiento", label: "Fecha de nacimiento", kind: "date", required: true },
    ],
  },
  {
    id: "domicilio",
    title: "Tu domicilio",
    intro: "Tiene que coincidir con el que figura en Mi Argentina y en tu perfil del REPROCANN.",
    fields: [
      { id: "domicilio", label: "Domicilio real", help: "El que aparece primero en Mi Argentina o en «Mis Datos» del REPROCANN. Calle y número.", kind: "text", required: true, max: 160, autoComplete: "street-address" },
      { id: "cp", label: "Código postal", kind: "text", required: true, max: 8, autoComplete: "postal-code" },
      { id: "localidad", label: "Localidad", kind: "text", required: true, max: 80, autoComplete: "address-level2" },
      { id: "provincia", label: "Provincia", kind: "text", required: true, max: 80, autoComplete: "address-level1" },
      { id: "domicilioCultivo", label: "Domicilio de cultivo", help: "Solo si es distinto del domicilio real. Escribí calle, número, código postal y localidad. Si te cultivan en un club, es la dirección del club.", kind: "text", required: false, max: 200 },
    ],
  },
  {
    id: "contacto",
    title: "Contacto y cobertura",
    intro: "Que estén activos: puede llegarte información por acá.",
    fields: [
      { id: "email", label: "Correo electrónico", kind: "email", required: true, max: 120, autoComplete: "email" },
      { id: "telefonoAdicional", label: "Teléfono de contacto adicional", help: "No es obligatorio. Con código de área, solo números.", kind: "tel", required: false, autoComplete: "tel" },
      { id: "obraSocial", label: "Obra social o prepaga", help: "Si no tenés, escribí «sin cobertura».", kind: "text", required: true, max: 80 },
    ],
  },
  {
    id: "salud",
    title: "Tu salud integral",
    intro: "Queremos conocerte mejor. Tus respuestas no condicionan la obtención del registro.",
    fields: [
      { id: "altura", label: "Altura", kind: "number", required: true, min: 50, maxValue: 250, unit: "cm", placeholder: "Ej.: 170" },
      { id: "peso", label: "Peso", kind: "number", required: true, min: 2, maxValue: 400, unit: "kg", placeholder: "Ej.: 70" },
      {
        id: "estudios",
        label: "Estudios: máximo alcanzado",
        kind: "radio",
        required: true,
        options: [
          "Primaria incompleta",
          "Primaria completa",
          "Secundario incompleto",
          "Secundario completo",
          "Terciario o licenciatura incompleta",
          "Terciario o licenciatura completa",
          "Grado incompleto",
          "Grado completo",
          "Posgrado / máster / doctorado incompleto",
          "Posgrado / máster / doctorado completo",
        ],
        other: true,
        max: 80,
      },
      { id: "ocupacion", label: "Ocupación actual", kind: "text", required: true, max: 80 },
    ],
  },
];

export const ALL_FIELDS: Field[] = SECTIONS.flatMap((s) => s.fields);
export type IntakeValues = Record<string, string>;
/** `consent`: la persona aceptó expresamente completar la ficha y el tratamiento de sus datos de salud (Ley 25.326). */
export type Intake = { v: 1; values: IntakeValues; at: string; consent: true };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Valor «limpio» de un campo (sin espacios de más; el número normaliza la coma decimal). */
export function cleanValue(f: Field, raw: unknown): string {
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (f.kind === "dni" || f.kind === "tel") return s.replace(/\D/g, "");
  if (f.kind === "number") return s.replace(",", ".");
  return s;
}

/** Mensaje de error en español o null si el valor es válido. */
export function validateField(f: Field, raw: unknown, now = Date.now()): string | null {
  const v = cleanValue(f, raw);
  if (!v) return f.required ? "Completá este dato." : null;
  if (f.max && v.length > f.max) return `Es demasiado largo (máximo ${f.max} caracteres).`;
  switch (f.kind) {
    case "dni":
      return /^\d{7,8}$/.test(v) ? null : "Ingresá tu DNI: 7 u 8 números, sin puntos.";
    case "email":
      return EMAIL.test(v) ? null : "Ingresá un correo válido.";
    case "tel":
      return v.length >= 8 && v.length <= 15 ? null : "Revisá el teléfono: entre 8 y 15 números, con código de área.";
    case "phone":
      return isValidArPhone(v) ? null : "Revisá el número: código de área y número, sin 0 ni 15.";
    case "date": {
      const t = Date.parse(`${v}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return "Revisá la fecha: día, mes y año (4 dígitos).";
      if (t > now) return "La fecha no puede ser futura.";
      if (now - t > 120 * 365.25 * 864e5) return "Revisá el año de nacimiento.";
      return null;
    }
    case "number": {
      const n = Number(v);
      if (!Number.isFinite(n)) return "Ingresá solo números.";
      if (f.min !== undefined && n < f.min) return `Revisá el valor: el mínimo es ${f.min} ${f.unit ?? ""}.`.trim();
      if (f.maxValue !== undefined && n > f.maxValue) return `Revisá el valor: el máximo es ${f.maxValue} ${f.unit ?? ""}.`.trim();
      return null;
    }
    case "text":
      if (f.id === "cp") return /^[A-Za-z0-9 ]{3,8}$/.test(v) ? null : "Revisá el código postal.";
      return null;
    default:
      return null;
  }
}

export function validateSection(s: Section, values: IntakeValues): Record<string, string> {
  const errs: Record<string, string> = {};
  for (const f of s.fields) {
    const e = validateField(f, values[f.id]);
    if (e) errs[f.id] = e;
  }
  return errs;
}

/** Validación del servidor: nunca confía en el navegador. Descarta campos desconocidos y devuelve null si algo no cumple. */
export function parseIntake(raw: unknown, now = Date.now()): Intake | null {
  if (!raw || typeof raw !== "object") return null;
  if ((raw as { consent?: unknown }).consent !== true) return null;
  const src = (raw as { values?: unknown }).values;
  if (!src || typeof src !== "object") return null;
  const values: IntakeValues = {};
  for (const f of ALL_FIELDS) {
    const v = cleanValue(f, (src as Record<string, unknown>)[f.id]);
    if (validateField(f, v, now)) return null;
    if (v) values[f.id] = v;
  }
  return { v: 1, values, at: new Date(now).toISOString(), consent: true };
}
