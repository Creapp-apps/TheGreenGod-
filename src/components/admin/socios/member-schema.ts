import { z } from "zod";
import { LEGAJO_MAX_CHARS } from "@/lib/socios/legajo";

/** "" / undefined → null, para que los opcionales vacíos nunca viajen como "". */
const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null
    ? null
    : typeof v === "string"
      ? v.trim() || null
      : v;

const optText = z.preprocess(emptyToNull, z.string().nullable());

export const memberSchema = z.object({
  first_name: z.string().trim().min(1, "Ingresá el nombre."),
  last_name: z.string().trim().min(1, "Ingresá el apellido."),
  dni: z.string().trim().min(1, "Ingresá el DNI."),
  birth_date: optText,
  address: optText,
  province: optText,
  phone: optText,
  email: z.preprocess(
    emptyToNull,
    z.string().email("Ingresá un email válido.").nullable(),
  ),
  display_name: optText,
  fee_amount: z.preprocess(
    emptyToNull,
    z.coerce.number().min(0, "La cuota no puede ser negativa.").nullable(),
  ),
  fee_period: z.preprocess(
    emptyToNull,
    z.enum(["mensual", "anual"]).nullable(),
  ),
  next_due_date: optText,
  cultivation_active: z.boolean().optional(),
  notes: optText,
  joined_at: optText,
  legajo: z.record(z.string(), z.string().max(LEGAJO_MAX_CHARS).optional()).optional(),
});

export type MemberFormInput = z.input<typeof memberSchema>;
export type MemberFormOutput = z.output<typeof memberSchema>;
