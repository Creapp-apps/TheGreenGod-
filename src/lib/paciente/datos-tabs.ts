// «Mis datos» del portal del paciente se organiza en pestañas, en vez de una sola página larga.

export type DatosTabId = "personales" | "reprocann" | "clinica" | "documentacion";

export const DATOS_TABS: { id: DatosTabId; label: string }[] = [
  { id: "personales", label: "Datos personales" },
  { id: "reprocann", label: "Reprocann" },
  { id: "clinica", label: "Información clínica" },
  { id: "documentacion", label: "Documentación" },
];

/** A qué pestaña pertenece cada sección que arma el servidor (por su título). */
const TAB_DE_SECCION: Record<string, DatosTabId> = {
  "Datos personales": "personales",
  "En la asociación": "personales",
  REPROCANN: "reprocann",
  "Datos clínicos": "clinica",
};

/** Las secciones de datos que se muestran en una pestaña, en el orden en que llegaron. */
export function seccionesDe<T extends { title: string }>(tab: DatosTabId, secciones: readonly T[]): T[] {
  return secciones.filter((s) => TAB_DE_SECCION[s.title] === tab);
}
