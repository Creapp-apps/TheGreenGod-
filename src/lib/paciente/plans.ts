import { z } from "zod";
import { isArte, type Arte } from "./artes";

// Planes / membresías de la dispensa: cuota mensual fija que cubre unos gramos. Se configuran por ONG (business_settings, clave «planes»).

export const PLANS_SETTINGS_KEY = "planes";
export const TONES = ["bronce", "plata", "oro", "grafito"] as const;
export type PlanTone = (typeof TONES)[number];

export type Plan = {
  /** Id estable: se genera al crear el plan y no cambia al renombrarlo. */
  slug: string;
  nombre: string;
  gramos: number;
  /** Cuota mensual en pesos. Sin cuota (null) el plan no se ofrece. */
  cuota: number | null;
  tono: PlanTone;
  beneficios: string[];
  /** Ids de las genéticas que incluye el plan. Una genética nueva no entra en ningún plan hasta que se la agrega. */
  geneticas: string[];
  /** Ilustración de la tarjeta (galería de `artes.ts`). Null = tarjeta clásica por color. */
  arte: Arte | null;
};

export const MAX_PLANS = 12;

export const DEFAULT_PLANS: Plan[] = [
  { slug: "bronce", nombre: "Bronce", gramos: 10, cuota: null, tono: "bronce", geneticas: [], arte: "jardin", beneficios: ["Genéticas base de la asociación", "Cobertura mensual de 10 g"] },
  { slug: "plata", nombre: "Plata", gramos: 20, cuota: null, tono: "plata", geneticas: [], arte: "laboratorio", beneficios: ["Más variedad de genéticas", "Envío bonificado", "Acceso bonificado a eventos"] },
  { slug: "oro", nombre: "Oro", gramos: 30, cuota: null, tono: "oro", geneticas: [], arte: "cosecha", beneficios: ["Acceso casi completo al catálogo", "Prioridad en la preparación", "Envío incluido", "Turno de consulta prioritario", "Acceso bonificado a eventos"] },
  { slug: "thegreengod", nombre: "TheGreenGod", gramos: 40, cuota: null, tono: "grafito", geneticas: [], arte: "leyenda", beneficios: ["Todas las genéticas, incluidas las ediciones limitadas", "Máxima prioridad de preparación y entrega", "Envío incluido y prioritario", "Turno de consulta prioritario", "Acceso bonificado a todos nuestros eventos"] },
];

/** Nivel que tenía cada plan fijo antes de que los planes fueran configurables: solo sirve para leer lo guardado entonces. */
const LEGACY_LEVEL: Record<string, number> = { bronce: 1, plata: 2, oro: 3, thegreengod: 4 };

export type StrainRef = { id: string; desde_plan: number | null };

const nombreSchema = z.string().trim().min(1).max(40);
const gramosSchema = z.number().positive().max(40).refine((g) => Math.round(g * 2) === g * 2);
const cuotaSchema = z.number().positive().max(100_000_000).nullable();
const beneficiosSchema = z.array(z.string().trim().min(1).max(120)).max(12);
const tonoSchema = z.enum(TONES);

/**
 * Planes a partir de lo guardado. Sin nada guardado (nunca se configuró): los cuatro por defecto. Con una lista guardada, esa lista
 * define los planes (también si está vacía). Lo inválido de cada campo cae al default del mismo `slug`, si lo hay.
 * Un plan guardado sin `geneticas` (anterior a que fueran configurables) recibe las que le correspondían por la regla vieja.
 */
export function parsePlans(value: unknown, strains: readonly StrainRef[] = []): Plan[] {
  const legacy = (slug: string): string[] => {
    const level = LEGACY_LEVEL[slug];
    return level === undefined ? [] : strains.filter((s) => s.desde_plan == null || s.desde_plan <= level).map((s) => s.id);
  };
  if (!Array.isArray(value)) return DEFAULT_PLANS.map((d) => ({ ...d, beneficios: [...d.beneficios], geneticas: legacy(d.slug) }));
  const out: Plan[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.slug !== "string" || !r.slug || r.slug.length > 40) continue;
    const d = DEFAULT_PLANS.find((x) => x.slug === r.slug);
    const nombre = nombreSchema.safeParse(r.nombre);
    const gramos = gramosSchema.safeParse(r.gramos);
    const cuota = cuotaSchema.safeParse(r.cuota);
    const tono = tonoSchema.safeParse(r.tono);
    const beneficios = beneficiosSchema.safeParse(r.beneficios);
    const n = nombre.success ? nombre.data : d?.nombre;
    if (!n) continue;
    out.push({
      slug: r.slug,
      nombre: n,
      gramos: gramos.success ? gramos.data : (d?.gramos ?? 10),
      cuota: cuota.success ? cuota.data : (d?.cuota ?? null),
      tono: tono.success ? tono.data : (d?.tono ?? "grafito"),
      beneficios: beneficios.success ? beneficios.data : [...(d?.beneficios ?? [])],
      geneticas: Array.isArray(r.geneticas) ? r.geneticas.filter((x): x is string => typeof x === "string") : legacy(r.slug),
      arte: isArte(r.arte) ? r.arte : r.arte === null ? null : (d?.arte ?? null),
    });
  }
  return out;
}

/** ¿El plan incluye esta genética? Única fuente de verdad del acceso. */
export const planIncluye = (plan: Pick<Plan, "geneticas">, strainId: string): boolean => plan.geneticas.includes(strainId);

/** Plan nuevo para «+ Crear»: sin cuota ni genéticas, así que no se ofrece hasta completarlo. */
export function nuevoPlan(existing: readonly Plan[]): Plan {
  const taken = new Set(existing.map((p) => p.slug));
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let slug = "";
  do {
    slug = "plan-" + Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  } while (taken.has(slug));
  return { slug, nombre: "Plan nuevo", gramos: 10, cuota: null, tono: "grafito", beneficios: [], geneticas: [], arte: "jardin" };
}

/**
 * Valida la lista que manda el editor (cliente = no confiable) y devuelve los planes listos para guardar.
 * `strainIds`: ids de genéticas que existen; los demás se descartan sin error.
 */
export function validarPlanes(input: unknown, strainIds: ReadonlySet<string>): { ok: true; plans: Plan[] } | { ok: false; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  if (!Array.isArray(input)) return { ok: false, fieldErrors: { planes: "No se pudo leer la lista de planes." } };
  if (input.length > MAX_PLANS) return { ok: false, fieldErrors: { planes: `Hasta ${MAX_PLANS} planes.` } };
  const plans: Plan[] = [];
  const slugs = new Set<string>();
  const names = new Map<string, string>();
  for (const raw of input) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const slug = typeof r.slug === "string" ? r.slug : "";
    if (!slug || slug.length > 40 || slugs.has(slug)) return { ok: false, fieldErrors: { planes: "Hay un plan repetido o sin identificador." } };
    slugs.add(slug);
    const nombre = nombreSchema.safeParse(r.nombre);
    if (!nombre.success) fieldErrors[`${slug}.nombre`] = "Poné un nombre (hasta 40 caracteres).";
    else {
      const k = nombre.data.toLowerCase();
      if (names.has(k)) fieldErrors[`${slug}.nombre`] = "Ya hay otro plan con ese nombre.";
      names.set(k, slug);
    }
    const gramos = gramosSchema.safeParse(r.gramos);
    if (!gramos.success) fieldErrors[`${slug}.gramos`] = "Los gramos van de 0,5 a 40, de a medio gramo.";
    const cuota = cuotaSchema.safeParse(r.cuota === undefined ? null : r.cuota);
    if (!cuota.success) fieldErrors[`${slug}.cuota`] = "Ingresá un monto mayor a cero, o dejalo vacío para no ofrecer el plan.";
    const beneficios = beneficiosSchema.safeParse(r.beneficios ?? []);
    if (!beneficios.success) fieldErrors[`${slug}.beneficios`] = "Hasta 12 beneficios de hasta 120 caracteres.";
    const tono = tonoSchema.safeParse(r.tono);
    const arte = r.arte === undefined || r.arte === null ? null : isArte(r.arte) ? r.arte : undefined;
    if (arte === undefined) fieldErrors[`${slug}.arte`] = "Elegí una de las ilustraciones.";
    const geneticas = [...new Set((Array.isArray(r.geneticas) ? r.geneticas : []).filter((x): x is string => typeof x === "string" && strainIds.has(x)))];
    if (cuota.success && cuota.data != null && geneticas.length === 0) fieldErrors[`${slug}.geneticas`] = "Elegí al menos una genética para ofrecer el plan.";
    if (nombre.success && gramos.success && cuota.success && beneficios.success) {
      plans.push({ slug, nombre: nombre.data, gramos: gramos.data, cuota: cuota.data, tono: tono.success ? tono.data : "grafito", beneficios: beneficios.data, geneticas, arte: arte ?? null });
    }
  }
  return Object.keys(fieldErrors).length > 0 ? { ok: false, fieldErrors } : { ok: true, plans };
}

/** Planes que se muestran al paciente: solo los que tienen cuota. */
export const offeredPlans = (plans: readonly Plan[]): Plan[] => plans.filter((p) => p.cuota != null && p.cuota > 0);

// ── Descuento por permanencia ───────────────────────────────────────────────────────────────────────────────────────
// Meses seguidos con un plan pagado: a los 3, 6, 12… la cuota del mes siguiente baja un escalón (configurable por ONG).

export const PERMANENCIA_KEY = "planes_permanencia";
export type PermanenciaStep = { desde: number; pct: number };

const stepSchema = z.object({ desde: z.number().int().min(1).max(120), pct: z.number().gt(0).max(50) });

/** Escalones guardados, ordenados de menor a mayor; lo inválido se descarta. Sin configurar = sin descuento. */
export function parsePermanencia(value: unknown): PermanenciaStep[] {
  const list = Array.isArray(value) ? value : [];
  return list
    .map((x) => stepSchema.safeParse(x))
    .flatMap((r) => (r.success ? [r.data] : []))
    .sort((a, b) => a.desde - b.desde);
}

const monthIndex = (ym: string): number | null => {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
};

/**
 * Meses seguidos con plan pagado que terminan en el MES ANTERIOR a `now` (los meses van como «AAAA-MM» en hora de Argentina).
 * El mes en curso no cuenta, así pedir dos planes el mismo mes no sube el descuento.
 */
export function consecutiveMonths(paidMonths: readonly string[], now: Date): number {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit" }).format(now).split("-");
  const have = new Set(paidMonths.map(monthIndex).filter((n): n is number => n !== null));
  let n = 0;
  for (let i = Number(y) * 12 + Number(m) - 2; have.has(i); i--) n++;
  return n;
}

/** Porcentaje del escalón más alto alcanzado con `months` meses seguidos (0 si no llega a ninguno). */
export const permanenceDiscount = (months: number, steps: readonly PermanenciaStep[]): number =>
  steps.reduce((pct, s) => (months >= s.desde && s.pct > pct ? s.pct : pct), 0);

/** Cuota con el descuento aplicado, en pesos enteros y nunca menor a 1. */
export const applyDiscount = (cuota: number, pct: number): number => Math.max(1, Math.round(cuota * (1 - pct / 100)));
