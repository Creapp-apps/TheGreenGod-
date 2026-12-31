// Respuestas del bot que dependen de cada ONG (precios, médicos, confianza). Se cargan desde
// Ajustes → Consultas del bot y viven en business_settings con la key `bot_faq`.
// Los valores y «¿Son de fiar?» son obligatorios para dar de alta una ONG: sin ellos el bot contesta con textos
// genéricos e incompletos. Solo «Otros valores y modalidades» es opcional.

import type { Plan } from "@/lib/paciente/plans";
import { planesCosto, planesCuota } from "./planes-faq";
import { DESCUENTO_TEXTO, formatArs, type IncorporacionPlan } from "@/lib/incorporacion/plan";

export const BOT_FAQ_KEY = "bot_faq";

export const BOT_FAQ_LIMITS = { valor: 80, texto: 600 } as const;

/** Respuestas propias de la ONG (fuera de los 8 temas fijos): key `bot_faq_extra`, valor `{ items: [{ titulo, respuesta }] }`. */
export const BOT_FAQ_EXTRA_KEY = "bot_faq_extra";
export const BOT_FAQ_EXTRA_LIMITS = { max: 10, titulo: 40, respuesta: 600 } as const;
export type BotFaqExtra = { titulo: string; respuesta: string };

export type BotFaqConfig = {
  /** Valor de la consulta médica, tal como se le dice al paciente (ej. «$60.000»). */
  consulta: string;
  /** ¿La ONG cobra la gestión del trámite? Con false el bot aclara que la gestión no tiene costo. */
  gestion_cobra: boolean;
  /** Valor de la gestión del trámite (solo si la ONG la cobra). */
  gestion: string;
  /** Cuota de socio. */
  cuota: string;
  /** Texto libre: modalidades, promociones, formas de pago. */
  valores: string;
  /** Texto libre: quiénes somos y cómo verificar que no es una estafa. */
  confianza: string;
  /** Opcional: cuánto suele demorar el trámite del REPROCANN, tal como se le dice al paciente (ej. «generalmente demora entre 24 y 48 hs»). */
  plazo?: string;
  /**
   * Opcional: cómo funcionan la cuota y la dispensa, tal como se le explica a quien pregunta cuánto cuesta asociarse.
   * `{{cuota}}` se reemplaza por la cuota cargada arriba (o la del plan de incorporación).
   */
  dispensa?: string;
  /**
   * Opcional: texto propio de la ONG para algunos temas fijos (envío, ubicación, confianza…), que pisa el genérico.
   * Párrafos separados por línea en blanco. Solo ids de `BOT_FAQ_TEMAS`.
   */
  temas?: Partial<Record<BotFaqTema, string>>;
};

/** Temas fijos que cada ONG puede redactar a su manera (los de precio van por su propia configuración). */
export const BOT_FAQ_TEMAS = ["envio", "ubicacion", "confianza", "beneficios", "cultivo", "catalogo", "web"] as const;
export type BotFaqTema = (typeof BOT_FAQ_TEMAS)[number];

export const EMPTY_BOT_FAQ: BotFaqConfig = { consulta: "", gestion_cobra: true, gestion: "", cuota: "", valores: "", confianza: "", plazo: "", dispensa: "", temas: {} };

/** Campos que la ONG tiene que completar (el resto es opcional). */
export const BOT_FAQ_REQUIRED = ["consulta", "gestion", "cuota"] as const;

/** Obligatorios según la config: si la gestión no se cobra, su valor no se pide. */
export function requiredFaqKeys(cfg: Pick<BotFaqConfig, "gestion_cobra">): (typeof BOT_FAQ_REQUIRED)[number][] {
  return BOT_FAQ_REQUIRED.filter((k) => k !== "gestion" || cfg.gestion_cobra);
}

/** Cantidad de campos obligatorios sin completar (alimenta el badge del menú). */
export function countMissingBotFaq(cfg: BotFaqConfig): number {
  return requiredFaqKeys(cfg).filter((k) => !(cfg[k] ?? "").trim()).length;
}

/** Respuesta del bot cuando la ONG no cobra la gestión: solo se paga la consulta con el profesional. */
export function gestionGratisText(consulta: string): string {
  return `La gestión administrativa del trámite no tiene costo alguno. Solo tiene costo la consulta con el profesional de la salud${consulta ? `: ${consulta}` : ""}.`;
}

/** Columnas que se leen de `doctors`. Lista blanca: el honorario solo sirve de respaldo del precio y no se muestra por médico. */
export const DOCTOR_PUBLIC_COLUMNS = "full_name,matricula,especialidad,refeps,fee_amount";

export type DoctorRow = {
  full_name: string;
  matricula: string | null;
  especialidad: string | null;
  refeps: string | null;
  fee_amount: number | string | null;
};

/** Respuestas ya resueltas (una lista de párrafos por tema) que pisan las del chat web. */
export type ResolvedFaq = { costo?: string[]; cuota?: string[]; extras?: BotFaqExtra[]; plazo?: string; temas?: Partial<Record<BotFaqTema, string[]>> };

const oneLine = (s: string) => s.replace(/\s*\n+\s*/g, " ");

const clean = (v: unknown, max: number): string => {
  if (typeof v !== "string") return "";
  const s = v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  return s.length > max ? "" : s;
};

/** Tolerante: lo desconocido, no-texto o pasado de largo se ignora (el bot vuelve al texto genérico). */
export function parseBotFaq(raw: unknown): BotFaqConfig {
  if (!raw || typeof raw !== "object") return EMPTY_BOT_FAQ;
  const o = raw as Record<string, unknown>;
  const gestion_cobra = o.gestion_cobra !== false;
  return {
    consulta: oneLine(clean(o.consulta, BOT_FAQ_LIMITS.valor)),
    gestion_cobra,
    gestion: gestion_cobra ? oneLine(clean(o.gestion, BOT_FAQ_LIMITS.valor)) : "",
    cuota: oneLine(clean(o.cuota, BOT_FAQ_LIMITS.valor)),
    valores: clean(o.valores, BOT_FAQ_LIMITS.texto),
    confianza: clean(o.confianza, BOT_FAQ_LIMITS.texto),
    plazo: oneLine(clean(o.plazo, BOT_FAQ_LIMITS.valor)),
    dispensa: clean(o.dispensa, BOT_FAQ_LIMITS.texto),
    temas: parseTemas(o.temas),
  };
}

/** Lista blanca de temas; lo que no es texto o pasa del largo se ignora (el bot vuelve al genérico). */
function parseTemas(raw: unknown): Partial<Record<BotFaqTema, string>> {
  const out: Partial<Record<BotFaqTema, string>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of BOT_FAQ_TEMAS) {
    const t = clean((raw as Record<string, unknown>)[id], BOT_FAQ_LIMITS.texto);
    if (t) out[id] = t;
  }
  return out;
}

const stripCtl = (v: unknown): string =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";

/**
 * Defensivo: acepta `{ items: [...] }` (o directamente la lista); ignora lo que no sea texto, limpia caracteres de control,
 * descarta entradas con título o respuesta vacíos y recorta a los límites (título en una línea). Máximo 10.
 */
export function parseBotFaqExtra(raw: unknown): BotFaqExtra[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? (raw as { items?: unknown }).items : null;
  if (!Array.isArray(list)) return [];
  const out: BotFaqExtra[] = [];
  for (const it of list) {
    if (out.length >= BOT_FAQ_EXTRA_LIMITS.max) break;
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const titulo = oneLine(stripCtl(o.titulo)).slice(0, BOT_FAQ_EXTRA_LIMITS.titulo).trim();
    const respuesta = stripCtl(o.respuesta).slice(0, BOT_FAQ_EXTRA_LIMITS.respuesta).trim();
    if (titulo && respuesta) out.push({ titulo, respuesta });
  }
  return out;
}

/**
 * Validación del formulario de respuestas propias (pura, la usa la server action): las filas totalmente vacías se ignoran;
 * una fila a medias o pasada de largo da error por campo (clave `<índice>.titulo` / `<índice>.respuesta`) en vez de perder el texto.
 */
export function validateBotFaqExtra(input: unknown): { items: BotFaqExtra[]; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  const rows = Array.isArray(input) ? input : [];
  const items: BotFaqExtra[] = [];
  rows.forEach((row, i) => {
    const o = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
    const titulo = oneLine(stripCtl(o.titulo));
    const respuesta = stripCtl(o.respuesta);
    if (!titulo && !respuesta) return;
    if (!titulo) fieldErrors[`${i}.titulo`] = "Poné un título corto para ubicarte.";
    else if (titulo.length > BOT_FAQ_EXTRA_LIMITS.titulo) fieldErrors[`${i}.titulo`] = `Hasta ${BOT_FAQ_EXTRA_LIMITS.titulo} caracteres.`;
    if (!respuesta) fieldErrors[`${i}.respuesta`] = "Escribí la respuesta del bot.";
    else if (respuesta.length > BOT_FAQ_EXTRA_LIMITS.respuesta) fieldErrors[`${i}.respuesta`] = `Hasta ${BOT_FAQ_EXTRA_LIMITS.respuesta} caracteres.`;
    items.push({ titulo, respuesta });
  });
  if (items.length > BOT_FAQ_EXTRA_LIMITS.max) fieldErrors.items = `Podés cargar hasta ${BOT_FAQ_EXTRA_LIMITS.max} respuestas.`;
  return { items, fieldErrors };
}

const paragraphs = (s: string): string[] => s.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

const money = (n: number): string => `$${Math.round(n).toLocaleString("es-AR")}`;

/** Honorario de respaldo: el menor honorario positivo de los médicos activos («desde» si difieren). */
function fallbackFee(doctors: DoctorRow[]): string | null {
  const fees = doctors.map((d) => Number(d.fee_amount)).filter((n) => Number.isFinite(n) && n > 0);
  if (fees.length === 0) return null;
  const min = Math.min(...fees);
  return fees.every((f) => f === min) ? money(min) : `desde ${money(min)}`;
}

/**
 * «¿Cuánto cuesta?». Prioridad: lo que cargó la ONG; si no cargó nada, el honorario del médico;
 * si tampoco hay, `undefined` (queda el texto genérico del chat web).
 * Cuota y alta: si la ONG no cargó la cuota a mano, salen del plan de incorporación (lo que cargó a mano siempre gana).
 */
export function costoAnswer(cfg: BotFaqConfig, doctors: DoctorRow[], plan?: IncorporacionPlan, planes: readonly Plan[] = []): string[] | undefined {
  const lines: string[] = [];
  let descuento = false;
  if (cfg.consulta) lines.push(`• Consulta médica: ${cfg.consulta}`);
  if (cfg.gestion_cobra && cfg.gestion) lines.push(`• Gestión del trámite: ${cfg.gestion}`);
  const membresia = planesCosto(planes);
  // Con membresías configuradas (Ajustes → Planes) mandan ellas: una cuota suelta cargada antes las contradiría.
  if (cfg.cuota && !membresia) lines.push(`• Cuota de socio: ${cfg.cuota}`);
  else if (plan && !membresia) {
    if (plan.expensa_monto !== null) {
      lines.push(`• Cuota de socio: ${formatArs(plan.expensa_monto)} por mes`);
    }
    if (plan.alta_monto !== null) {
      lines.push(`• Alta de asociación: ${formatArs(plan.alta_monto)}`);
      descuento = plan.alta_descontable;
    }
  }
  if (membresia) lines.push(membresia);
  if (lines.length === 0 && cfg.valores === "" && !cfg.dispensa) {
    const fee = fallbackFee(doctors);
    if (!fee) return undefined;
    lines.push(`• Consulta médica: ${fee}`);
  }
  const out = ["El trámite ante el Estado es gratuito."];
  if (lines.length > 0) out.push(`Valores de {{ong.name}}:\n${lines.join("\n")}`);
  if (!cfg.gestion_cobra) out.push(gestionGratisText(cfg.consulta));
  if (descuento) out.push(DESCUENTO_TEXTO);
  if (cfg.dispensa && !membresia) out.push(...dispensaParagraphs(cfg, plan));
  if (cfg.valores) out.push(...paragraphs(cfg.valores));
  return out;
}

/** Texto de «Cuota y dispensa» con {{cuota}} reemplazado por el valor cargado (o el de la expensa del plan). */
function dispensaParagraphs(cfg: BotFaqConfig, plan: IncorporacionPlan | undefined): string[] {
  const cuota = cfg.cuota || (plan?.expensa_monto != null ? formatArs(plan.expensa_monto) : "");
  return paragraphs(cfg.dispensa!.replace(/\{\{\s*cuota\s*\}\}/gi, cuota || "la cuota"));
}

/**
 * «¿Cómo funciona la cuota mensual y la dispensa?»: el texto que la ONG cargó en «Cuota y dispensa»
 * (con {{cuota}} reemplazado por el valor de la cuota). Sin texto cargado, responde como «¿Cuánto cuesta?».
 */
export function cuotaAnswer(cfg: BotFaqConfig, plan: IncorporacionPlan | undefined, costo: string[] | undefined, planes: readonly Plan[] = []): string[] | undefined {
  // Las membresías configuradas en Ajustes → Planes van primero; si la ONG además cargó su propio texto, sigue a continuación.
  const membresias = planesCuota(planes);
  // Con planes, el texto de dispensa cargado antes (otro modelo de cuota) no se suma: se contradirían.
  if (membresias) return membresias;
  return cfg.dispensa ? dispensaParagraphs(cfg, plan) : costo;
}

export function resolveFaq(cfg: BotFaqConfig, doctors: DoctorRow[], plan?: IncorporacionPlan, extras?: BotFaqExtra[], planes: readonly Plan[] = []): ResolvedFaq {
  const costo = costoAnswer(cfg, doctors, plan, planes);
  const temas = Object.fromEntries(Object.entries(cfg.temas ?? {}).map(([k, v]) => [k, paragraphs(v ?? "")]).filter(([, v]) => (v as string[]).length));
  return { costo, cuota: cuotaAnswer(cfg, plan, costo, planes), ...(cfg.plazo ? { plazo: cfg.plazo } : {}), ...(extras?.length ? { extras } : {}), ...(Object.keys(temas).length ? { temas } : {}) };
}
