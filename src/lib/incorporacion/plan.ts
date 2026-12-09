// Plan de cuotas de cada ONG para la incorporación de socios. Se carga desde Ajustes → Incorporación y vive en
// business_settings con la key `incorporacion_plan`. Tolerante: lo desconocido o inválido vuelve al default.

export const INCORPORACION_PLAN_KEY = "incorporacion_plan";

export const PLAN_LIMITS = { mensaje: 600, montoMax: 100_000_000, diasMin: 1, diasMax: 30 } as const;

export type VencimientosDias = {
  por_contactar: number;
  contactada: number;
  condiciones_aceptadas: number;
  alta_pagada: number;
};

export type IncorporacionPlan = {
  alta_monto: number | null;
  expensa_monto: number | null;
  /** Siempre "mensual": la membresía es mensual (la columna se conserva por compatibilidad). */
  expensa_periodo: "mensual";
  alta_descontable: boolean;
  vencimientos_dias: VencimientosDias;
  mensaje: string;
};

export const DESCUENTO_TEXTO = "El alta se descuenta de tu primera membresía mensual.";

export const DEFAULT_MENSAJE =
  "Hola {nombre}, gracias por completar el formulario. Te cuento cómo es asociarte:\n\n" +
  "• Alta de asociación: {alta}\n" +
  "• Membresía mensual: {expensa}\n" +
  "{descuento}\n\n" +
  "Si te parece bien, avanzamos con tu alta. Cualquier duda, escribime.";

export const DEFAULT_PLAN: IncorporacionPlan = {
  alta_monto: null,
  expensa_monto: null,
  expensa_periodo: "mensual",
  alta_descontable: false,
  vencimientos_dias: { por_contactar: 2, contactada: 2, condiciones_aceptadas: 2, alta_pagada: 2 },
  mensaje: DEFAULT_MENSAJE,
};

const monto = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > PLAN_LIMITS.montoMax) return null;
  return n;
};

const dias = (v: unknown, fallback: number): number => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < PLAN_LIMITS.diasMin || n > PLAN_LIMITS.diasMax) return fallback;
  return n;
};

export function parsePlan(raw: unknown): IncorporacionPlan {
  if (!raw || typeof raw !== "object") return DEFAULT_PLAN;
  const o = raw as Record<string, unknown>;
  const v = (o.vencimientos_dias && typeof o.vencimientos_dias === "object" ? o.vencimientos_dias : {}) as Record<string, unknown>;
  const d = DEFAULT_PLAN.vencimientos_dias;
  const mensaje = typeof o.mensaje === "string" ? o.mensaje.replace(/\r\n?/g, "\n").trim() : "";
  return {
    alta_monto: monto(o.alta_monto),
    expensa_monto: monto(o.expensa_monto),
    expensa_periodo: "mensual",
    alta_descontable: o.alta_descontable === true,
    vencimientos_dias: {
      por_contactar: dias(v.por_contactar, d.por_contactar),
      contactada: dias(v.contactada, d.contactada),
      condiciones_aceptadas: dias(v.condiciones_aceptadas, d.condiciones_aceptadas),
      alta_pagada: dias(v.alta_pagada, d.alta_pagada),
    },
    mensaje: mensaje && mensaje.length <= PLAN_LIMITS.mensaje ? mensaje : DEFAULT_MENSAJE,
  };
}

/** Montos obligatorios sin cargar (alta y membresía mensual): alimenta el badge del menú. */
export function countMissingPlan(p: IncorporacionPlan): number {
  return (p.alta_monto === null ? 1 : 0) + (p.expensa_monto === null ? 1 : 0);
}

export function isPlanConfigured(p: IncorporacionPlan): boolean {
  return p.alta_monto !== null && p.expensa_monto !== null;
}

export function formatArs(n: number): string {
  return "$" + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

const A_CONFIRMAR = "a confirmar";

export function renderMensaje(p: IncorporacionPlan, vars: { nombre: string }): string {
  const alta = p.alta_monto !== null ? formatArs(p.alta_monto) : A_CONFIRMAR;
  const expensa = p.expensa_monto !== null ? formatArs(p.expensa_monto) + " por mes" : A_CONFIRMAR;
  const descuento = p.alta_descontable && p.alta_monto !== null ? DESCUENTO_TEXTO : "";
  return p.mensaje
    .replaceAll("{nombre}", vars.nombre)
    .replaceAll("{alta}", alta)
    .replaceAll("{expensa}", expensa)
    .replaceAll("{membresia}", expensa)
    .replaceAll("{descuento}", descuento)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
