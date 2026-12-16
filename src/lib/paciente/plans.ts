import { z } from "zod";

// Planes / membresías de la dispensa: cuota mensual fija que cubre unos gramos. Se configuran por ONG (business_settings, clave «planes»).

export const PLANS_SETTINGS_KEY = "planes";
export const TONES = ["bronce", "plata", "oro", "grafito"] as const;
export type PlanTone = (typeof TONES)[number];

export type Plan = {
  slug: string;
  nombre: string;
  gramos: number;
  /** Cuota mensual en pesos. Sin cuota (null) el plan no se ofrece. */
  cuota: number | null;
  tono: PlanTone;
  rank: number;
  beneficios: string[];
};

export const DEFAULT_PLANS: Plan[] = [
  { slug: "bronce", nombre: "Bronce", gramos: 10, cuota: null, tono: "bronce", rank: 1, beneficios: ["Genéticas base de la asociación", "Cobertura mensual de 10 g"] },
  { slug: "plata", nombre: "Plata", gramos: 20, cuota: null, tono: "plata", rank: 2, beneficios: ["Más variedad de genéticas", "Envío bonificado", "Acceso bonificado a eventos"] },
  { slug: "oro", nombre: "Oro", gramos: 30, cuota: null, tono: "oro", rank: 3, beneficios: ["Acceso casi completo al catálogo", "Prioridad en la preparación", "Envío incluido", "Turno de consulta prioritario", "Acceso bonificado a eventos"] },
  { slug: "thegreengod", nombre: "TheGreenGod", gramos: 40, cuota: null, tono: "grafito", rank: 4, beneficios: ["Todas las genéticas, incluidas las ediciones limitadas", "Máxima prioridad de preparación y entrega", "Envío incluido y prioritario", "Turno de consulta prioritario", "Acceso bonificado a todos nuestros eventos"] },
];

const saved = z.object({
  slug: z.string().min(1).max(40),
  nombre: z.string().trim().min(1).max(40).optional(),
  gramos: z.number().positive().max(40).optional(),
  cuota: z.number().positive().max(100_000_000).nullable().optional(),
  tono: z.enum(TONES).optional(),
  beneficios: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
});

/** Mezcla lo guardado con los planes por defecto (por slug). Lo inválido se ignora campo por campo. */
export function parsePlans(value: unknown): Plan[] {
  const list = Array.isArray(value) ? value : [];
  return DEFAULT_PLANS.map((d) => {
    const raw = list.find((x) => x && typeof x === "object" && (x as { slug?: unknown }).slug === d.slug);
    const base = saved.safeParse(raw);
    const s = base.success ? base.data : null;
    // un campo inválido no tira el resto: se valida cada uno por su lado
    const r = (raw ?? {}) as Record<string, unknown>;
    const pick = <K extends keyof typeof saved.shape>(k: K) => (saved.shape[k].safeParse(r[k]).success ? (r[k] as never) : undefined);
    return {
      ...d,
      nombre: s?.nombre ?? pick("nombre") ?? d.nombre,
      gramos: s?.gramos ?? pick("gramos") ?? d.gramos,
      cuota: s?.cuota ?? pick("cuota") ?? d.cuota,
      tono: s?.tono ?? pick("tono") ?? d.tono,
      beneficios: s?.beneficios ?? pick("beneficios") ?? d.beneficios,
    };
  });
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
