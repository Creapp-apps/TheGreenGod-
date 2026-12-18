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

export const LEAD_MOTIVOS = ["asociarme", "socio", "otra"] as const;
export const LEAD_MENSAJE_MIN = 20;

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
    motivo: z.enum(LEAD_MOTIVOS, { error: "Elegí qué necesitás." }),
    mensaje: optStr,
    consentimiento,
    website: honeypot,
  })
  .refine((v) => Boolean(v.telefono) || Boolean(v.email), {
    message: "Dejanos un teléfono o un email para contactarte.",
    path: ["telefono"],
  })
  // Quien quiere asociarse tiene su propio formulario y quien ya es socio habla directo con el equipo: acá solo entran dudas concretas.
  .refine((v) => v.motivo === "otra", {
    message: "Para este motivo no hace falta enviar el formulario.",
    path: ["motivo"],
  })
  .refine((v) => (v.mensaje ?? "").length >= LEAD_MENSAJE_MIN, {
    message: `Contanos tu consulta en al menos ${LEAD_MENSAJE_MIN} caracteres.`,
    path: ["mensaje"],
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

export const CONSENT_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/;
const consentDoc = z.object({ file: z.string().regex(CONSENT_FILE_RE), name: z.string().trim().max(120) });

/** Edad mínima para asociarse: 18, sin excepción. */
export const EDAD_MINIMA = 18;
export const MENOR_DE_EDAD = "Para asociarte tenés que ser mayor de 18 años.";

/** Edad cumplida hoy a partir de AAAA-MM-DD (fecha inválida => 0, que no pasa la regla). */
export function edadDesdeIso(iso: string, now: Date = new Date()): number {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return 0;
  let edad = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) edad -= 1;
  return edad;
}

const reqStr = (msg: string) => z.string().trim().min(1, msg);

// Camino A: solicitud de asociación de quien ya tiene REPROCANN activo.
// El código de vinculación es obligatorio (spec 5.5). El número de trámite ya no se pide.
// Datos del formulario (paso 1). La firma se agrega en el paso 2 (asociacionSchema).
export const asociacionDatosSchema = z.object({
  nombre,
  apellido: reqStr("Ingresá tu apellido."),
  // Solo mayores de 18, sin excepción (el bot y la web comparten esta regla).
  edad: z.coerce.number().int("Ingresá una edad válida.").positive("Ingresá una edad válida.").min(EDAD_MINIMA, MENOR_DE_EDAD),
  // Fecha exacta (AAAA-MM-DD): se guarda con la solicitud para dar de alta sin volver a pedirla.
  fecha_nacimiento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((iso) => edadDesdeIso(iso) >= EDAD_MINIMA, MENOR_DE_EDAD)
    .nullish(),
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
  diagnostico: z.string().trim().max(600).default(""),
  // Consentimiento informado subido por la persona (nombre generado por el servidor); reemplaza a los datos del tratamiento.
  consentimiento_doc: consentDoc.nullish(),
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
  // El consentimiento informado firmado es obligatorio (es la documentación para el alta en REPROCANN): de ahí salen el médico,
  // la matrícula y el diagnóstico, que ya no se tipean.
  medico_tratante: z.string().trim().max(120).default(""),
  medico_matricula: z.string().trim().max(40).default(""),
  diagnostico: z.string().trim().max(600).default(""),
});

/** El consentimiento informado se sube en el paso de documentos (puede enviarse después): ya no es obligatorio en los datos. */
export function missingConsentDoc(v: { consentimiento_doc?: unknown }): boolean {
  return !v.consentimiento_doc;
}
// `firma_alta` es la firma de la solicitud de membresía (paso Documentos). Es opcional acá a propósito: si falta, el envío responde
// «solicitud_pendiente» (mensaje claro) en vez de «datos inválidos»; si viene, tiene que ser un PNG válido.
export const asociacionWebSchema = asociacionWebDatosSchema.extend({ firma: asociacionSchema.shape.firma, firma_alta: asociacionSchema.shape.firma.nullish(), firma_alta_at: z.string().max(40).nullish() });

export type LeadFormInput = z.infer<typeof leadFormSchema>;
export type PublicBookingInput = z.infer<typeof publicBookingSchema>;
export type AsociacionInput = z.infer<typeof asociacionSchema>;
export type AsociacionDatosInput = z.infer<typeof asociacionDatosSchema>;
