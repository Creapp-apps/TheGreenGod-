// Consulta clínica inicial que completa la médica con el paciente (videollamada o presencial). Es declarativa, como la ficha
// del paciente: para sumar o cambiar una pregunta se edita CONSULT_STEPS; el asistente, la validación del servidor y el volcado
// a la admisión salen de acá. Los valores son siempre texto. Datos de salud (Ley 25.326): nunca se registran en logs.

export type ConsultKind = "textarea" | "text" | "scale10" | "scale100" | "choice";

export type ConsultField = {
  id: string;
  label: string;
  help?: string;
  kind: ConsultKind;
  required?: boolean;
  max?: number;
  options?: string[];
  placeholder?: string;
};

export type ConsultStep = { id: string; title: string; intro: string; fields: ConsultField[] };

export const CONSULT_STEPS: ConsultStep[] = [
  {
    id: "motivo",
    title: "Motivo de consulta",
    intro: "Qué trae a la persona y desde cuándo.",
    fields: [
      { id: "motivo", label: "Motivo de consulta", help: "Con las palabras de la persona, lo más fiel posible.", kind: "textarea", required: true, max: 2000 },
      { id: "evolucion", label: "Tiempo de evolución", help: "Desde cuándo tiene estos síntomas.", kind: "text", max: 200, placeholder: "Ej: hace 3 años" },
    ],
  },
  {
    id: "diagnostico",
    title: "Diagnóstico y antecedentes",
    intro: "Lo que indica la historia clínica y lo que cuenta la persona.",
    fields: [
      { id: "diagnostico", label: "Diagnóstico", kind: "textarea", required: true, max: 4000 },
      { id: "antecedentes", label: "Antecedentes relevantes", help: "Personales, familiares, cirugías, alergias.", kind: "textarea", max: 4000 },
    ],
  },
  {
    id: "medicacion",
    title: "Medicación y tratamientos",
    intro: "Qué toma hoy y qué probó antes.",
    fields: [
      { id: "medicacion", label: "Medicación actual", help: "Fármaco, dosis y frecuencia.", kind: "textarea", max: 4000 },
      { id: "tratamientosPrevios", label: "Tratamientos previos y resultado", kind: "textarea", max: 4000 },
      { id: "cannabis", label: "Experiencia con cannabis", kind: "choice", options: ["Nunca consumió", "Consumió alguna vez", "Consume actualmente"] },
    ],
  },
  {
    id: "dolor",
    title: "Dolor y calidad de vida",
    intro: "Línea base para medir la evolución en los próximos controles.",
    fields: [
      { id: "dolorPromedio", label: "Dolor promedio (0 = sin dolor, 10 = el peor)", kind: "scale10" },
      { id: "dolorPeor", label: "Peor dolor reciente", kind: "scale10" },
      { id: "calidadVida", label: "Calidad de vida percibida (0 a 100)", help: "100 es la mejor calidad de vida.", kind: "scale100" },
    ],
  },
  {
    id: "plan",
    title: "Evaluación y plan",
    intro: "Impresión de la médica y qué se indica.",
    fields: [
      { id: "evaluacion", label: "Evaluación", kind: "textarea", required: true, max: 4000 },
      { id: "indicaciones", label: "Indicaciones y plan de tratamiento", kind: "textarea", required: true, max: 4000 },
      { id: "proximoControl", label: "Próximo control", kind: "choice", options: ["En 1 mes", "En 3 meses", "En 6 meses", "En 12 meses"] },
    ],
  },
  {
    id: "cierre",
    title: "Cierre",
    intro: "Últimos datos antes de terminar la consulta.",
    fields: [
      { id: "reprocann", label: "¿Corresponde iniciar el trámite REPROCANN?", kind: "choice", required: true, options: ["Sí", "No", "A evaluar"] },
      { id: "observaciones", label: "Observaciones", kind: "textarea", max: 4000 },
    ],
  },
];

export const CONSULT_FIELDS: ConsultField[] = CONSULT_STEPS.flatMap((s) => s.fields);
export type ConsultValues = Record<string, string>;
export type Consultation = { v: 1; values: ConsultValues; at: string; done: boolean };

export function cleanConsultValue(f: ConsultField, raw: unknown): string {
  const s = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
  if (f.kind === "scale10" || f.kind === "scale100") {
    const n = Number(s);
    const top = f.kind === "scale10" ? 10 : 100;
    return s !== "" && Number.isFinite(n) && Number.isInteger(n) && n >= 0 && n <= top ? String(n) : "";
  }
  if (f.kind === "choice") return f.options?.includes(s) ? s : "";
  return s.slice(0, f.max ?? 2000);
}

/** Campos obligatorios sin completar en un paso. */
export function missingInStep(step: ConsultStep, values: ConsultValues): string[] {
  return step.fields.filter((f) => f.required && !values[f.id]).map((f) => f.id);
}

/** Valida lo que llega del navegador: descarta lo desconocido. Con `finish`, exige los campos obligatorios de todos los pasos. */
export function parseConsultation(raw: unknown, finish: boolean, now = Date.now()): Consultation | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const values: ConsultValues = {};
  for (const f of CONSULT_FIELDS) {
    const v = cleanConsultValue(f, src[f.id]);
    if (v) values[f.id] = v;
  }
  if (finish && CONSULT_STEPS.some((s) => missingInStep(s, values).length)) return null;
  return { v: 1, values, at: new Date(now).toISOString(), done: finish };
}

/** Marca del bloque ya volcado a la admisión: evita duplicarlo si se importa dos veces. */
export const CONSULT_MARK = "[Consulta inicial]";

/** Qué se vuelca a la admisión clínica: columnas propias (diagnóstico, medicación, línea base) y un bloque para las notas. */
export function consultationToAdmission(c: Consultation) {
  const v = c.values;
  const n = (x?: string) => (x === undefined || x === "" ? null : Number(x));
  const fecha = new Date(c.at).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
  const lines = [
    `${CONSULT_MARK} Realizada el ${fecha}.`,
    v.motivo ? `Motivo: ${v.motivo}` : null,
    v.evolucion ? `Evolución: ${v.evolucion}` : null,
    v.antecedentes ? `Antecedentes: ${v.antecedentes}` : null,
    v.tratamientosPrevios ? `Tratamientos previos: ${v.tratamientosPrevios}` : null,
    v.cannabis ? `Cannabis: ${v.cannabis}` : null,
    v.evaluacion ? `Evaluación: ${v.evaluacion}` : null,
    v.indicaciones ? `Indicaciones: ${v.indicaciones}` : null,
    v.proximoControl ? `Próximo control: ${v.proximoControl}` : null,
    v.reprocann ? `Trámite REPROCANN: ${v.reprocann}` : null,
    v.observaciones ? `Observaciones: ${v.observaciones}` : null,
  ];
  return {
    diagnosis: v.diagnostico ?? null,
    medications: v.medicacion ?? null,
    baseline_pain_avg: n(v.dolorPromedio),
    baseline_pain_worst: n(v.dolorPeor),
    baseline_qol: n(v.calidadVida),
    notes: lines.filter(Boolean).join("\n"),
  };
}
