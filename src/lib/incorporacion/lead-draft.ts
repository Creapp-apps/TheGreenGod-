import type { RequestLeadRow } from "@/lib/incorporacion/request-data";

// Una solicitud que no vino por el chat (formulario web, o datos que cargó/leyó el equipo) tiene todo en la ficha de la persona
// pero el borrador del bot vacío. La declaración jurada se arma desde el borrador: acá se completa con lo que ya tiene la ficha.
// Lo que ya está en el borrador manda; solo se llenan los vacíos.

type Draft = Record<string, string | undefined>;
const has = (v: unknown): boolean => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "";

/** Campos del borrador que la ficha puede aportar y el borrador no tiene. Puro y testeable. */
export function draftFromLead(draft: Draft, l: RequestLeadRow): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (k: string, v: unknown) => {
    if (!has(draft[k]) && has(v)) out[k] = String(v).trim();
  };
  const full = (l.contacts?.display_name ?? "").trim().replace(/\s+/g, " ");
  if (full && !has(draft.nombre) && !has(draft.apellido)) {
    const [first, ...rest] = full.split(" ");
    if (first && rest.length) {
      out.nombre = first;
      out.apellido = rest.join(" ");
    }
  }
  put("fecha_nacimiento", l.fecha_nacimiento);
  put("edad", l.edad);
  put("dni", l.dni);
  put("email", l.contacts?.email);
  put("telefono", l.contacts?.phone);
  put("codigo_vinculacion", l.codigo_vinculacion);
  put("domicilio", l.domicilio);
  put("localidad", l.localidad);
  put("provincia", l.provincia);
  put("medico_tratante", l.medico_tratante);
  put("medico_matricula", l.medico_matricula);
  put("diagnostico", l.diagnostico);
  return out;
}
