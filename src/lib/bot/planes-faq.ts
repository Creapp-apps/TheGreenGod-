import { offeredPlans, type Plan } from "@/lib/paciente/plans";

const money = (n: number): string => `$${Math.round(n).toLocaleString("es-AR")}`;
const grams = (g: number): string => `${Number.isInteger(g) ? g : String(g).replace(".", ",")} g`;

/**
 * «¿Cómo funciona la cuota?»: las membresías que la ONG configuró en Ajustes → Planes (nombre, gramos por mes y cuota) y cómo se usan.
 * Sin planes con cuota devuelve undefined: el bot responde con el texto de siempre.
 */
export function planesCuota(plans: readonly Plan[]): string[] | undefined {
  const ofrecidos = offeredPlans(plans);
  if (ofrecidos.length === 0) return undefined;
  const lines = ofrecidos.map((p) => `• ${p.nombre}: ${grams(p.gramos)} por mes · ${money(p.cuota ?? 0)}`);
  return [
    `La membresía de {{ong.name}} es una cuota mensual fija que cubre una cantidad de gramos por mes. Hay ${ofrecidos.length === 1 ? "un plan" : `${ofrecidos.length} planes`}:\n${lines.join("\n")}`,
    "La cuota se abona por adelantado, cada mes. Cada plan incluye ciertas genéticas y, al hacer tu pedido, repartís los gramos del plan entre ellas. No se cobra por gramo.",
    "Elegís tu membresía la primera vez que entrás a tu portal de socio.",
  ];
}

/** Línea de «¿Cuánto cuesta?» con la membresía mensual (desde cuánto, si hay varios planes). */
export function planesCosto(plans: readonly Plan[]): string | undefined {
  const ofrecidos = offeredPlans(plans);
  if (ofrecidos.length === 0) return undefined;
  const min = Math.min(...ofrecidos.map((p) => p.cuota ?? 0));
  return ofrecidos.length === 1 ? `• Membresía mensual: ${money(min)}` : `• Membresía mensual: desde ${money(min)} (${ofrecidos.length} planes)`;
}
