import { z } from "zod";

// Ficha profesional del médico. Nace vacía: el médico la completa desde Configuración.
// Los campos de texto aceptan "" (se guardan como null).

const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().optional());
const optYmd = z.preprocess((v) => (v === "" || v == null ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional());
const optYear = z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().min(1930).max(2100).nullable().optional());

export const doctorProfileSchema = z.object({
  full_name: z.string().trim().min(1).max(120),
  dni: optText(20),
  cuit: optText(20),
  birth_date: optYmd,
  email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().email().max(200).nullable().optional()),
  phone: optText(40),
  address: optText(300),
  city: optText(120),
  province: optText(120),
  especialidad: optText(120),
  degree_title: optText(200),
  university: optText(200),
  graduation_year: optYear,
  matricula: optText(60),
  matricula_jurisdiction: optText(120),
  refeps: optText(60),
  reprocann_prescriber: optText(60),
  bio: optText(2000),
});
export type DoctorProfileInput = z.input<typeof doctorProfileSchema>;

/** Campos de la ficha que cuentan para el avance (los obligatorios para operar como prescriptor). */
export const PROFILE_REQUIRED = [
  "full_name",
  "dni",
  "cuit",
  "birth_date",
  "email",
  "phone",
  "especialidad",
  "degree_title",
  "university",
  "matricula",
  "matricula_jurisdiction",
  "refeps",
  "reprocann_prescriber",
] as const;

export type DocType = { key: string; title: string; description: string; required: boolean; expires: boolean };

/** Documentación del profesional de la salud que prescribe cannabis medicinal (REPROCANN, Argentina). */
export const DOCTOR_DOC_TYPES: readonly DocType[] = [
  { key: "titulo", title: "Título universitario (diploma)", description: "Título de médico/a, frente y dorso, o su certificado legalizado.", required: true, expires: false },
  { key: "matricula", title: "Matrícula profesional", description: "Constancia de matrícula vigente (nacional o provincial).", required: true, expires: true },
  { key: "refeps", title: "Constancia REFEPS", description: "Registro Federal de Profesionales de la Salud.", required: true, expires: false },
  { key: "reprocann", title: "Inscripción como prescriptor REPROCANN", description: "Constancia de alta como profesional prescriptor en el registro.", required: true, expires: true },
  { key: "dni", title: "DNI", description: "Frente y dorso.", required: true, expires: false },
  { key: "cuit", title: "Constancia de CUIT / inscripción fiscal", description: "Constancia de AFIP/ARCA para facturar honorarios.", required: false, expires: false },
  { key: "seguro", title: "Seguro de mala praxis", description: "Póliza vigente de responsabilidad profesional.", required: true, expires: true },
  { key: "antecedentes", title: "Certificado de antecedentes penales", description: "Certificado de buena conducta vigente.", required: false, expires: true },
  { key: "capacitacion", title: "Capacitación en cannabis medicinal", description: "Cursos, diplomaturas o certificados de formación.", required: true, expires: false },
  { key: "otro", title: "Otro documento", description: "Cualquier otro respaldo profesional.", required: false, expires: false },
];
export const DOC_TYPE_KEYS = DOCTOR_DOC_TYPES.map((d) => d.key);
export const DOCTOR_DOC_MAX = 8; // archivos por tipo
export const DOCTOR_DOC_MAX_BYTES = 10 * 1024 * 1024;
export const DOCTOR_DOC_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;

/** Título, diploma o certificación del profesional: datos escritos y/o un archivo (PDF o imagen). */
export type DoctorCredential = {
  id: string;
  title: string;
  institution: string | null;
  year: number | null;
  file: { path: string; name: string; size: number; mime: string } | null;
  created_at: string;
};
export const CREDENTIAL_MAX = 30;

export type DoctorDoc = { id: string; type: string; name: string; path: string; size: number; mime: string; expires_on: string | null; uploaded_at: string };

export type Completion = { percent: number; missingFields: string[]; missingDocs: string[]; expiringDocs: { id: string; title: string; expires_on: string; vencido: boolean }[] };

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Avance de la ficha: campos obligatorios completos + documentos obligatorios cargados. `today` = YYYY-MM-DD. */
export function profileCompletion(profile: Record<string, unknown>, docs: DoctorDoc[], today: string): Completion {
  const missingFields = PROFILE_REQUIRED.filter((k) => {
    const v = profile[k];
    return v == null || (typeof v === "string" && v.trim() === "");
  });
  const requiredDocs = DOCTOR_DOC_TYPES.filter((d) => d.required);
  const missingDocs = requiredDocs.filter((d) => !docs.some((f) => f.type === d.key)).map((d) => d.title);
  const soon = addDays(today, 30);
  const expiringDocs = docs
    .filter((f) => f.expires_on && f.expires_on <= soon)
    .map((f) => ({ id: f.id, title: DOCTOR_DOC_TYPES.find((d) => d.key === f.type)?.title ?? f.name, expires_on: f.expires_on as string, vencido: (f.expires_on as string) < today }));
  const total = PROFILE_REQUIRED.length + requiredDocs.length;
  const done = total - missingFields.length - missingDocs.length;
  return { percent: Math.round((done / total) * 100), missingFields: [...missingFields], missingDocs, expiringDocs };
}
