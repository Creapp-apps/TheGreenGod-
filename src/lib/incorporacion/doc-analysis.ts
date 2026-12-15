import { toIso } from "@/lib/socios/credential-check";
import type { Observed } from "@/lib/socios/cross-check";
import { namesMatch } from "@/lib/asociacion/consent-check";

// Resultado de la revisión con IA de un documento que subió el equipo (detector + extractor). Lógica pura y testeable.
// La IA solo transcribe: acá se decide qué avisar y qué datos vacíos de la solicitud se pueden completar. Nunca se pisa un dato ya cargado.

export type DocEstado = "ok" | "aviso" | "no_corresponde" | "sin_revisar";
export type DocAnalisis = { estado: DocEstado; mensajes: string[]; at: string; /** El archivo trae frente y dorso juntos: el otro lado se da por cargado. */ ambasCaras?: boolean };

export type LeadSnapshot = { dni: string | null; nombre: string; fecha_nacimiento: string | null; domicilio: string | null; localidad: string | null; provincia: string | null; medico_tratante: string | null; medico_matricula: string | null; diagnostico: string | null };
export type LeadPatch = Partial<Record<"dni" | "fecha_nacimiento" | "domicilio" | "localidad" | "provincia" | "medico_tratante" | "medico_matricula" | "diagnostico", string>>;

const digits = (s?: string | null) => (s ?? "").replace(/\D/g, "");
const empty = (s?: string | null) => !s || !s.trim();

export const FIELD_LABEL: Record<keyof LeadPatch, string> = {
  dni: "DNI",
  fecha_nacimiento: "Fecha de nacimiento",
  domicilio: "Domicilio",
  localidad: "Localidad",
  provincia: "Provincia",
  medico_tratante: "Médico tratante",
  medico_matricula: "Matrícula",
  diagnostico: "Diagnóstico",
};

/** Datos que la IA leyó del documento y la solicitud todavía no tiene. */
export function fillFromObserved(obs: Observed, lead: LeadSnapshot, diagnostico?: string): LeadPatch {
  const patch: LeadPatch = {};
  const dni = digits(obs.dni);
  if (empty(lead.dni) && dni.length >= 7 && dni.length <= 9) patch.dni = dni;
  const nac = toIso(obs.nacimiento);
  if (empty(lead.fecha_nacimiento) && nac) patch.fecha_nacimiento = nac;
  const dom = [obs.calle, obs.altura].filter(Boolean).join(" ").trim();
  if (empty(lead.domicilio) && dom) patch.domicilio = dom.slice(0, 120);
  if (empty(lead.localidad) && obs.localidad) patch.localidad = obs.localidad.slice(0, 80);
  if (empty(lead.provincia) && obs.provincia) patch.provincia = obs.provincia.slice(0, 60);
  if (empty(lead.medico_tratante) && obs.medico) patch.medico_tratante = obs.medico.slice(0, 80);
  if (empty(lead.medico_matricula) && obs.matricula) patch.medico_matricula = obs.matricula.slice(0, 20);
  if (empty(lead.diagnostico) && diagnostico) patch.diagnostico = diagnostico.slice(0, 300);
  return patch;
}

/** Avisos al cruzar lo que dice el documento con lo que ya está cargado. */
export function crossWarnings(obs: Observed, lead: LeadSnapshot): string[] {
  const out: string[] = [];
  const got = digits(obs.dni);
  const have = digits(lead.dni);
  if (got.length >= 7 && have.length >= 7 && got !== have) out.push(`El DNI del documento (${got}) no coincide con el cargado (${have}).`);
  if (obs.nombre && lead.nombre.trim()) {
    const [first, ...rest] = lead.nombre.trim().split(/\s+/);
    if (!namesMatch(obs.nombre, first ?? "", rest.join(" "))) out.push(`El nombre del documento («${obs.nombre}») no parece coincidir con «${lead.nombre}».`);
  }
  return out;
}

export const NO_CORRESPONDE: Record<string, string> = {
  no_es_dni: "El archivo no parece un DNI.",
  no_es_credencial: "El archivo no parece una credencial REPROCANN.",
  no_es_consentimiento: "El archivo no parece un consentimiento informado.",
};

/** Convierte el resultado de un lector (DNI, credencial o consentimiento) en lo que se guarda y se muestra. */
export function summarize(r: { ok: true; alertas?: { message: string }[] } | { ok: false; error: string }, warnings: string[], at = new Date().toISOString()): DocAnalisis {
  if (!r.ok) {
    if (r.error in NO_CORRESPONDE) return { estado: "no_corresponde", mensajes: [NO_CORRESPONDE[r.error]], at };
    if (r.error === "no_legible") return { estado: "aviso", mensajes: ["No se pudo leer con claridad: revisalo a mano."], at };
    return { estado: "sin_revisar", mensajes: ["No se pudo revisar con IA: revisalo a mano."], at };
  }
  const mensajes = [...warnings, ...(r.alertas ?? []).map((a) => a.message)];
  return mensajes.length ? { estado: "aviso", mensajes: mensajes.slice(0, 4), at } : { estado: "ok", mensajes: ["Lectura correcta: coincide con la solicitud."], at };
}
