import { capitalDeProvincia } from "./capitales";
import type { OrgSettings } from "@/lib/org/settings";

// Texto de la Declaración Jurada del Paciente (Res. 1780/2025 del Ministerio de Salud).
// Vive acá, separado de la UI y del PDF, para poder revisarlo/cambiarlo sin tocar la
// lógica de firma. Los datos de la ONG salen de Ajustes; los del paciente, del formulario.
//
// ESTADO LEGAL: texto aprobado por el cliente (revisión legal cerrada).
export const DJ_VERSION = "2026-12-01";
export const DJ_LEGAL_REVIEW: "pendiente" | "aprobado" = "aprobado";

export type DjPatient = {
  nombre: string;
  apellido: string;
  dni: string;
  domicilio: string;
  localidad: string;
  provincia: string;
  medico_tratante: string;
  medico_matricula: string;
  diagnostico: string;
  /** Código de vinculación REPROCANN: lo usa la solicitud de membresía en su bloque de firma. */
  codigo_vinculacion?: string;
};

export type DjDocument = {
  title: string;
  subtitle: string;
  paragraphs: string[];
  closing: string;
  signature: { label: string; aclaracion: string; dni: string; /** Código de vinculación REPROCANN (solo la solicitud de membresía). */ codigo?: string };
  version: string;
};

const TZ = "America/Argentina/Buenos_Aires";

/** Día, mes (en letras) y año según la hora de Buenos Aires. */
export function dateParts(d: Date): { day: number; month: string; year: number } {
  const f = (opt: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("es-AR", { timeZone: TZ, ...opt }).format(d);
  return { day: Number(f({ day: "numeric" })), month: f({ month: "long" }), year: Number(f({ year: "numeric" })) };
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export type DjError = "org_incompleta";

/** Arma el documento. Devuelve error si faltan razón social o CUIT en Ajustes. */
export function buildDeclaracionJurada(
  patient: DjPatient,
  org: OrgSettings,
  signedAt: Date,
): { ok: true; doc: DjDocument } | { ok: false; error: DjError } {
  if (!org.legal_name || !org.cuit) return { ok: false, error: "org_incompleta" };

  const full = clean(`${patient.nombre} ${patient.apellido}`);
  const where = clean([patient.domicilio, patient.localidad, patient.provincia].filter(Boolean).join(", "));
  const ong = `“${org.legal_name}”`;
  const registro = org.reprocann_registration
    ? ` (inscripción N° ${org.reprocann_registration})`
    : "";
  const { day, month, year } = dateParts(signedAt);
  // Sin médico cargado (el chat no lo pide: lo asigna el equipo al revisar), el texto remite al legajo en vez de dejar espacios en blanco.
  const sinMedico = !clean(patient.medico_tratante) || !clean(patient.medico_matricula);
  const profesional = sinMedico
    ? `un/a profesional médico/a, cuyo nombre y Matrícula Profesional serán consignados por la ONG ${ong} en mi legajo`
    : `${clean(patient.medico_tratante)}, Matrícula Profesional N° ${clean(patient.medico_matricula)}`;

  const paragraphs = [
    `Yo, ${full}, DNI N° ${clean(patient.dni)}, con domicilio en ${where}, declaro bajo juramento lo siguiente:`,

    `Que me encuentro bajo tratamiento médico supervisado por ${profesional}, quien ha prescripto el uso de cannabis medicinal con fines terapéuticos y/o paliativos del dolor, en virtud de un diagnóstico fundado que acredita la existencia de ${clean(patient.diagnostico)}, conforme a lo previsto por la Ley N° 27.350 y su normativa reglamentaria.`,

    `Que he otorgado al referido profesional mi consentimiento informado, habiendo sido debidamente asesorado respecto de los alcances, beneficios, limitaciones y riesgos del tratamiento prescripto, en cumplimiento de los principios de autonomía y acceso informado a terapias no convencionales reguladas por el Estado Nacional.`,

    `Que, en virtud de lo anterior, he solicitado voluntariamente ser incorporado/a como usuario/a vinculado/a a la ONG ${ong}, CUIT N° ${org.cuit}, organización dedicada al acompañamiento de pacientes que requieren cannabis medicinal.`,

    `Que presto mi conformidad expresa para que dicha organización solicite mi vinculación como paciente ante el REPROCANN, y renuncio de manera voluntaria e informada a ejercer el rol de autocultivador/a, así como a delegar el cultivo en otro sujeto autorizado por ley, distinto de la ONG mencionada.`,

    `Que la mencionada entidad se encuentra inscripta ante el Registro del Programa de Cannabis (REPROCANN)${registro}, siendo ello condición legal indispensable para habilitar la producción y provisión de cannabis medicinal en forma segura, controlada y conforme los requisitos sanitarios exigidos por la Resolución Ministerial N° 1780/2025.`,

    `Que, en virtud de lo expuesto, presto mi consentimiento expreso e informado para que la presente declaración, así como los antecedentes médicos pertinentes vinculados a mi tratamiento, sean presentados por la ONG ${ong} ante la autoridad administrativa o judicial competente, a efectos de solicitar la correspondiente habilitación que le permita proveer el cannabis medicinal prescripto, garantizando así la continuidad del tratamiento indicado y el pleno ejercicio de mis derechos.`,
  ];

  return {
    ok: true,
    doc: {
      title: "DECLARACIÓN JURADA PACIENTE.",
      subtitle: "Res 1780/2025 Ministerio de Salud de la Nación",
      paragraphs,
      closing: `En prueba de conformidad, firmo la presente declaración jurada en la ciudad de ${capitalDeProvincia(patient.provincia) ?? clean(patient.localidad)}, a los ${day} días del mes de ${month} del año ${year}.`,
      signature: { label: "Firma del paciente", aclaracion: full, dni: clean(patient.dni) },
      version: sinMedico ? `${DJ_VERSION}-medico-a-designar` : DJ_VERSION,
    },
  };
}

/** Texto plano completo del documento (lo que se guarda como evidencia de lo firmado). */
export function djPlainText(doc: DjDocument): string {
  return [
    `${doc.title} ${doc.subtitle}`,
    ...doc.paragraphs,
    doc.closing,
    `${doc.signature.label}: [firmado]`,
    `Aclaración: ${doc.signature.aclaracion}`,
    `DNI: ${doc.signature.dni}`,
  ].join("\n\n");
}
