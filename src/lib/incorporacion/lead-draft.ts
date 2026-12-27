import { EDAD_MINIMA, edadDesdeIso } from "@/lib/publico/schemas";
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

export type DatosDocumento = {
  nombre: string; apellido: string; dni: string; domicilio: string; localidad: string; provincia: string;
  medico_tratante: string; medico_matricula: string; diagnostico: string; codigo_vinculacion?: string;
};

/**
 * Datos de la ficha para armar la solicitud de membresía y la declaración jurada. Pide solo lo que esos textos usan: nombre y apellido,
 * DNI, domicilio, localidad, provincia y una edad ≥ 18 (por fecha de nacimiento o edad). Teléfono, email y código de vinculación son
 * opcionales: no se imprimen en el documento (el código sí, si ya está cargado). Si falta algo, devuelve cuáles son.
 */
export function datosParaDocumento(l: RequestLeadRow): { ok: true; datos: DatosDocumento } | { ok: false; faltan: string[] } {
  const d = draftFromLead({}, l);
  const faltan: string[] = [];
  const nombrePendiente = !d.nombre || !d.apellido || /^sin nombre$/i.test((l.contacts?.display_name ?? "").trim());
  if (nombrePendiente) faltan.push("nombre y apellido");
  if (!d.dni) faltan.push("DNI");
  const edad = d.fecha_nacimiento ? edadDesdeIso(d.fecha_nacimiento) : Number(d.edad);
  if (!d.fecha_nacimiento && !d.edad) faltan.push("fecha de nacimiento");
  else if (!(edad >= EDAD_MINIMA)) faltan.push("fecha de nacimiento válida (mayor de 18)");
  if (!d.domicilio) faltan.push("domicilio");
  if (!d.localidad) faltan.push("localidad");
  if (!d.provincia) faltan.push("provincia");
  if (faltan.length) return { ok: false, faltan };
  return {
    ok: true,
    datos: {
      nombre: d.nombre, apellido: d.apellido, dni: d.dni, domicilio: d.domicilio, localidad: d.localidad, provincia: d.provincia,
      medico_tratante: d.medico_tratante ?? "", medico_matricula: d.medico_matricula ?? "", diagnostico: d.diagnostico ?? "",
      ...(d.codigo_vinculacion ? { codigo_vinculacion: d.codigo_vinculacion } : {}),
    },
  };
}
