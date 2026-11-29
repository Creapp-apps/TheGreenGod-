import { z } from "zod";
import { isSafeHttpUrl } from "@/lib/turnos/url";

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null
    ? null
    : typeof v === "string"
      ? v.trim() || null
      : v;

const optText = z.preprocess(emptyToNull, z.string().nullable());

export const caseSchema = z
  .object({
    contactId: optText,
    display_name: optText,
    email: z.preprocess(emptyToNull, z.string().email("Email inválido.").nullable()),
    phone: optText,
    memberId: optText,
    doctorId: optText,
    appointmentId: optText,
    credential_url: z.preprocess(
      emptyToNull,
      z
        .string()
        .refine(isSafeHttpUrl, "Ingresá una URL válida (http o https).")
        .nullable(),
    ),
    notes: optText,
  })
  .refine((v) => !!(v.contactId || v.display_name || v.email || v.phone), {
    message: "Elegí un contacto o ingresá nombre, email o teléfono.",
    path: ["display_name"],
  });

export type CaseFormInput = z.input<typeof caseSchema>;
export type CaseFormOutput = z.output<typeof caseSchema>;
