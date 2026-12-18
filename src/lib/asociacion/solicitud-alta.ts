import { dateParts, type DjDocument, type DjPatient } from "./declaracion-jurada";
import type { OrgSettings } from "@/lib/org/settings";

// Texto de la «Nota de solicitud de membresía. Declaración jurada y compromiso de indemnidad» que firma la persona al asociarse.
// Es el modelo OFICIAL del abogado (docx «solicitud membresia actualizada»): los párrafos van literales; solo se llenan los
// espacios en blanco (la ONG y la fecha). Vive acá, separado de la UI y del PDF, para poder cambiarlo sin tocar la lógica de firma.
// Si el abogado actualiza el texto: se cambia acá y se sube SA_VERSION.
//
// ESTADO LEGAL: texto oficial entregado por el abogado.
export const SA_VERSION = "2026-12-18";
export const SA_LEGAL_REVIEW: "pendiente" | "aprobado" = "aprobado";

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Arma el documento. Devuelve error si faltan razón social o CUIT en Ajustes (igual que la declaración jurada). */
export function buildSolicitudAlta(
  patient: DjPatient,
  org: OrgSettings,
  signedAt: Date,
): { ok: true; doc: DjDocument } | { ok: false; error: "org_incompleta" } {
  if (!org.legal_name || !org.cuit) return { ok: false, error: "org_incompleta" };

  const ong = clean(org.legal_name);
  const { day, month, year } = dateParts(signedAt);
  const codigo = clean(patient.codigo_vinculacion ?? "");

  const paragraphs = [
    `Buenos Aires, ${day} de ${month} de ${year}.`,
    `COMISIÓN DIRECTIVA ${ong}`,
    "S/D",
    `Tengo el agrado de dirigirme a la honorable Comisión Directiva a fin de solicitarle la inscripción bajo la categoría socio adherente a ${ong}. Para ello adjunto por la presente el certificado de inscripción al REPROCANN, conjuntamente con la indicación médica y el código de vinculación correspondiente.`,
    "Asimismo, solicito acceder al acompañamiento y tratamiento con cannabis medicinal a través de la Asociación, atento a que no me encuentro en condiciones de obtenerlo mediante autocultivo propio. A tal fin, me comprometo a brindar información médica veraz, suficiente y actualizada, a seguir las indicaciones del equipo médico y/o técnico de la Asociación, y a informar cualquier modificación en mi situación frente al REPROCANN. La información personal y médica aportada será tratada con carácter confidencial, salvo requerimiento legal de autoridad competente.",
    "Me comprometo a no ceder bajo ningún título a terceros la medicina dispensada y a dejar indemne frente a eventuales investigaciones penales a la asociación y a la totalidad de sus miembros.",
    "Declaro que he tenido acceso al reglamento interno de la asociación y comprendo mis obligaciones y derechos como socio adherente.",
  ];

  return {
    ok: true,
    doc: {
      title: "NOTA DE SOLICITUD DE MEMBRESÍA.",
      subtitle: "DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD.",
      paragraphs,
      // El modelo oficial no trae fórmula de cierre.
      closing: "",
      signature: { label: "Firma del paciente", aclaracion: clean(`${patient.nombre} ${patient.apellido}`), dni: clean(patient.dni), ...(codigo ? { codigo } : {}) },
      version: SA_VERSION,
    },
  };
}

/** Texto plano completo del documento (lo que se guarda como evidencia de lo firmado). Misma estructura de bloques que la declaración jurada. */
export function saPlainText(doc: DjDocument): string {
  return [
    `${doc.title} ${doc.subtitle}`,
    ...doc.paragraphs,
    ...(doc.closing ? [doc.closing] : []),
    `${doc.signature.label}: [firmado]`,
    `Aclaración: ${doc.signature.aclaracion}`,
    `DNI: ${doc.signature.dni}`,
    ...(doc.signature.codigo ? [`Código de vinculación REPROCANN: ${doc.signature.codigo}`] : []),
  ].join("\n\n");
}
