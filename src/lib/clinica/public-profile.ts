import type { DoctorCredential } from "@/lib/clinica/doctor-profile";

/**
 * Lo que el paciente puede ver del profesional antes de sacar turno: formación y registros que dan confianza.
 * NUNCA incluye DNI, CUIT, fecha de nacimiento, mail, teléfono, domicilio, documentos, archivos ni firma.
 */
export type PublicDoctorProfile = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  especialidad: string | null;
  degree_title: string | null;
  university: string | null;
  graduation_year: number | null;
  matricula: string | null;
  matricula_jurisdiction: string | null;
  refeps: string | null;
  reprocann_prescriber: string | null;
  bio: string | null;
  credentials: { title: string; institution: string | null; year: number | null }[];
};

export const PUBLIC_PROFILE_COLUMNS =
  "id,full_name,avatar_url,especialidad,degree_title,university,graduation_year,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,bio,credentials";

/** Igual que la anterior sin `credentials` (literal aparte: el escáner de permisos exige selects literales). */
export const PUBLIC_PROFILE_COLUMNS_BASE =
  "id,full_name,avatar_url,especialidad,degree_title,university,graduation_year,matricula,matricula_jurisdiction,refeps,reprocann_prescriber,bio";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Whitelist explícita: cualquier otra columna de la fila se descarta. */
export function toPublicProfile(row: Record<string, unknown>): PublicDoctorProfile {
  const creds = Array.isArray(row.credentials) ? (row.credentials as Partial<DoctorCredential>[]) : [];
  return {
    id: String(row.id),
    full_name: String(row.full_name ?? ""),
    avatar_url: str(row.avatar_url),
    especialidad: str(row.especialidad),
    degree_title: str(row.degree_title),
    university: str(row.university),
    graduation_year: typeof row.graduation_year === "number" ? row.graduation_year : null,
    matricula: str(row.matricula),
    matricula_jurisdiction: str(row.matricula_jurisdiction),
    refeps: str(row.refeps),
    reprocann_prescriber: str(row.reprocann_prescriber),
    bio: str(row.bio),
    credentials: creds
      .filter((c) => c && typeof c.title === "string" && c.title.trim())
      .map((c) => ({ title: c.title!.trim(), institution: str(c.institution), year: typeof c.year === "number" ? c.year : null })),
  };
}
