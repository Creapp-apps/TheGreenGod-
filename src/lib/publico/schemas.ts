import { isValidArPhone } from "@/lib/phone/ar-phone";
import { isValidLinkCode, normalizeLinkCode } from "@/lib/reprocann/link-code";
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

const strictPhoneMsg = "Revisá tu teléfono: código de área y número, sin 0 ni 15.";

export const leadFormSchema = z
  .object({
    nombre,
    telefono: optStr.refine((v) => v === undefined || isValidArPhone(v), strictPhoneMsg),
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
  dni: z
    .string()
    .trim()
    .regex(/^\d{7,8}$/, "Ingresá tu DNI: 7 u 8 números, sin puntos."),
  // Opcional: quien recién empieza el trámite todavía no lo tiene. Si lo escribe, tiene que ser válido.
  codigoVinculacion: z
    .string()
    .optional()
    .transform((v) => normalizeLinkCode(v ?? ""))
    .refine((v) => v === "" || isValidLinkCode(v), "Revisá tu código de vinculación."),
  telefono: z
    .string()
    .trim()
    .min(1, "Ingresá tu teléfono.")
    .refine(isValidArPhone, strictPhoneMsg),
  email: z.string().trim().email("Ingresá un email válido."),
  consentimiento,
  website: honeypot,
  doctorId: z.string().uuid(),
  startsAt: z.string().min(1),
  durationMin: z.coerce.number().int().positive(),
  // Comprobante ya subido (nombre generado por el servidor); se valida de nuevo al reservar.
  paymentProof: z.unknown().optional(),
  // Historia clínica: se valida de nuevo en el servidor (parseIntake).
  intake: z.unknown().optional(),
});

const reqStr = (msg: string) => z.string().trim().min(1, msg);

// Camino A: solicitud de asociación de quien ya tiene REPROCANN activo.
// El código de vinculación es obligatorio (spec 5.5). El número de trámite ya no se pide.
// Datos del formulario (paso 1). La firma se agrega en el paso 2 (asociacionSchema).
export const asociacionDatosSchema = z.object({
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
  // Datos para la declaración jurada del paciente.
  domicilio: reqStr("Ingresá tu domicilio (calle y número).").max(160),
  localidad: reqStr("Ingresá tu localidad.").max(80),
  provincia: reqStr("Ingresá tu provincia.").max(80),
  // Opcionales acá: en el chat los asigna el equipo al revisar el trámite. El formulario web los sigue exigiendo (asociacionWebDatosSchema).
  medico_tratante: z.string().trim().max(120).default(""),
  medico_matricula: z.string().trim().max(40).default(""),
  diagnostico: reqStr("Ingresá tu diagnóstico.").max(600),
  consentimiento,
  website: honeypot,
});

// PNG dibujado a mano en el pad de firma, como data URL (≈ decenas de KB).
export const FIRMA_MAX_CHARS = 400_000;
export const asociacionSchema = asociacionDatosSchema.extend({
  firma: z
    .string()
    .max(FIRMA_MAX_CHARS, "La firma es demasiado grande.")
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/, "Firmá el documento para continuar."),
});

/** Formulario web de asociación: teléfono estricto (+549…). El schema base queda permisivo porque lo comparten los borradores del bot. */
export const asociacionWebDatosSchema = asociacionDatosSchema.extend({
  telefono: z.string().trim().min(1, "Ingresá tu teléfono.").refine(isValidArPhone, strictPhoneMsg),
  medico_tratante: reqStr("Ingresá el nombre de tu médico tratante.").max(120),
  medico_matricula: reqStr("Ingresá la matrícula de tu médico.").max(40),
});
export const asociacionWebSchema = asociacionWebDatosSchema.extend({ firma: asociacionSchema.shape.firma });

export type LeadFormInput = z.infer<typeof leadFormSchema>;
export type PublicBookingInput = z.infer<typeof publicBookingSchema>;
export type AsociacionInput = z.infer<typeof asociacionSchema>;
export type AsociacionDatosInput = z.infer<typeof asociacionDatosSchema>;
