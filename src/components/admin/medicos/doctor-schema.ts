import { z } from "zod";

/** "" / undefined → null, para que los opcionales vacíos nunca viajen como "". */
const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null
    ? null
    : typeof v === "string"
      ? v.trim() || null
      : v;

const optText = z.preprocess(emptyToNull, z.string().nullable());

export const doctorSchema = z.object({
  full_name: z.string().trim().min(1, "Ingresá el nombre."),
  matricula: optText,
  refeps: optText,
  especialidad: optText,
  fee_amount: z.preprocess(
    emptyToNull,
    z.coerce.number().min(0, "El monto no puede ser negativo.").nullable(),
  ),
  notes: optText,
});

export type DoctorFormInput = z.input<typeof doctorSchema>;
export type DoctorFormOutput = z.output<typeof doctorSchema>;
