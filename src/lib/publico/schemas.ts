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

const reqStr = (msg: string) => z.string().trim().min(1, msg);

// Camino A: solicitud de asociación de quien ya tiene REPROCANN activo.
// Código de vinculación y Número de trámite son obligatorios (spec 5.5).
export const asociacionSchema = z.object({
  nombre,
  apellido: reqStr("Ingresá tu apellido."),
  edad: z.coerce.number().int("Ingresá una edad válida.").positive("Ingresá una edad válida."),
  telefono: reqStr("Ingresá tu teléfono."),
  email: z.string().trim().email("Ingresá un email válido."),
  dni: reqStr("Ingresá tu DNI."),
  codigo_vinculacion: z
    .string()
    .trim()
    .length(13, "El código de vinculación tiene 13 caracteres."),
  numero_tramite: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "El número de trámite tiene 6 dígitos."),
  consentimiento,
  website: honeypot,
});

export type LeadFormInput = z.infer<typeof leadFormSchema>;
export type PublicBookingInput = z.infer<typeof publicBookingSchema>;
export type AsociacionInput = z.infer<typeof asociacionSchema>;
