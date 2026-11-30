import { z } from "zod";

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null ? null : typeof v === "string" ? v.trim() || null : v;

const text = (max: number) => z.preprocess(emptyToNull, z.string().max(max, `Máximo ${max} caracteres.`).nullable());

// Edición manual de un lead por el staff: datos del contacto + datos cargados en el formulario.
export const leadEditSchema = z.object({
  display_name: text(120),
  phone: text(40),
  email: z.preprocess(emptyToNull, z.string().email("Email inválido.").nullable()),
  dni: text(20),
  edad: z.preprocess(
    (v) => (v === "" || v === undefined || v === null ? null : Number(v)),
    z.number("Edad inválida.").int("Edad inválida.").min(0, "Edad inválida.").max(120, "Edad inválida.").nullable(),
  ),
  codigo_vinculacion: text(40),
  numero_tramite: text(20),
  domicilio: text(160),
  localidad: text(80),
  provincia: text(80),
  medico_tratante: text(120),
  medico_matricula: text(40),
  diagnostico: text(600),
  notes: text(2000),
});

export type LeadEditInput = Partial<z.input<typeof leadEditSchema>>;
export type LeadEditOutput = z.output<typeof leadEditSchema>;
