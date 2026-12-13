// Reglas puras del módulo clínico (sin base de datos): fáciles de probar y compartidas entre servidor y pantalla.

export const FOLLOW_UP_MONTHS = [1, 2, 3, 6, 12] as const;
export const DEFAULT_FOLLOW_UP_MONTHS = 6;
export const EXPIRING_DAYS = 30;

/** % de mejoría del dolor respecto de la evolución anterior (EVA 0–10). Positivo = mejoró. null si falta algún dato. */
export function improvementPercent(prevEva: number | null | undefined, eva: number | null | undefined): number | null {
  if (prevEva == null || eva == null || prevEva <= 0) return null;
  return Math.round(((prevEva - eva) / prevEva) * 1000) / 10;
}

/** Fecha (YYYY-MM-DD) a `months` meses de `from`, sin pasarse de fin de mes (31/ene + 1 mes = 28/feb). */
export function followUpDate(from: string, months: number): string {
  const [y, m, d] = from.slice(0, 10).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** Días de anticipación con que se avisa al profesional que un control necesita renovarse. */
export const CONTROL_ALERT_DAYS = 10;

/** «En 3 meses» → fecha del control a partir del día de la consulta; null si la opción no es válida. */
export function controlDateFromChoice(choice: string | undefined, from: string): string | null {
  const m = /^En (\d{1,2}) mes(?:es)?$/.exec(choice ?? "");
  return m ? followUpDate(from, Number(m[1])) : null;
}

export type FollowUpStatus = "vencido" | "por_vencer" | "ok" | "sin_fecha";

/** Estado del control: vencido (ya pasó), por vencer (dentro de EXPIRING_DAYS) u ok. `today` = YYYY-MM-DD de la zona del club. */
export function followUpStatus(date: string | null | undefined, today: string): FollowUpStatus {
  if (!date) return "sin_fecha";
  if (date < today) return "vencido";
  return daysBetween(today, date) <= EXPIRING_DAYS ? "por_vencer" : "ok";
}

export function daysBetween(a: string, b: string): number {
  const da = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const db = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((db - da) / 86_400_000);
}

// ---------- Plantillas ----------

export const FIELD_TYPES = ["text", "textarea", "select", "checkbox", "date", "eva"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type TemplateField = { id: string; label: string; type: FieldType; required: boolean; options?: string[] };

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "Texto corto",
  textarea: "Texto largo",
  select: "Opciones",
  checkbox: "Sí / No",
  date: "Fecha",
  eva: "Dolor (EVA 0–10)",
};

/**
 * Valida y limpia lo cargado en una plantilla: solo campos que la plantilla define, con el tipo correcto.
 * Devuelve los datos limpios y los ids de campos obligatorios sin completar.
 */
export function cleanTemplateData(
  fields: TemplateField[],
  raw: Record<string, unknown>,
): { data: Record<string, string | boolean | number>; missing: string[] } {
  const data: Record<string, string | boolean | number> = {};
  const missing: string[] = [];
  for (const f of fields) {
    const v = raw[f.id];
    let out: string | boolean | number | undefined;
    if (f.type === "checkbox") out = v === true || v === "true";
    else if (f.type === "eva") {
      const n = typeof v === "number" ? v : v === "" || v == null ? NaN : Number(v);
      if (Number.isFinite(n) && n >= 0 && n <= 10) out = Math.round(n);
    } else if (f.type === "date") out = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
    else if (f.type === "select") out = typeof v === "string" && (f.options ?? []).includes(v) ? v : undefined;
    else out = typeof v === "string" && v.trim() ? v.trim().slice(0, 4000) : undefined;
    if (out === undefined || (f.type !== "checkbox" && out === "")) {
      if (f.required) missing.push(f.id);
      continue;
    }
    if (f.type === "checkbox" && f.required && out !== true) missing.push(f.id);
    data[f.id] = out;
  }
  return { data, missing };
}

/** Reemplaza {{clave}} del cuerpo de un modelo de documento. Las claves desconocidas se dejan vacías. */
export function renderBody(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, k: string) => vars[k.toLowerCase()] ?? "");
}

export const BODY_VARS = ["socio", "dni", "fecha", "medico", "matricula"] as const;

// ---------- Adjuntos ----------

export type Attachment = { path: string; name: string; size: number; type: string };
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;

export function safeFileName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\w.\- ]+/g, "").trim().replace(/\s+/g, "-").replace(/^\.+/, "");
  return (base || "archivo").slice(-80);
}
