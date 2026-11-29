import { z } from "zod";

const consentimiento = z.literal(true, {
  error: "Tenés que aceptar el consentimiento para continuar.",
});
const honeypot = z.string().optional();
const nombre = z.string().trim().min(1, "Ingresá tu nombre.");
const optStr = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

export const leadFormSchema = z
  .object({
    nombre,
    telefono: optStr,
    email: z
      .string()
      .trim()
      .email("Ingresá un email válido.")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    mensaje: optStr,
    consentimiento,
    website: honeypot,
  })
  .refine((v) => Boolean(v.telefono) || Boolean(v.email), {
    message: "Dejanos un teléfono o un email para contactarte.",
    path: ["telefono"],
  });

export const publicBookingSchema = z.object({
  nombre,
  dni: z.string().trim().min(1, "Ingresá tu DNI."),
  telefono: z.string().trim().min(1, "Ingresá tu teléfono."),
  email: z.string().trim().email("Ingresá un email válido."),
  consentimiento,
  website: honeypot,
  doctorId: z.string().uuid(),
  startsAt: z.string().min(1),
  durationMin: z.coerce.number().int().positive(),
});

export type LeadFormInput = z.infer<typeof leadFormSchema>;
export type PublicBookingInput = z.infer<typeof publicBookingSchema>;
