// Mensajes prediseñados que vienen con la plataforma (no hay que cargarlos): cómo funciona la asociación y las membresías de la ONG.
// Las membresías salen de Ajustes → Planes, así el mensaje nunca queda desactualizado. Los emojis encabezan cada línea (no van sueltos entre párrafos).

import { offeredPlans, type Plan } from "@/lib/paciente/plans";
import type { Plantilla } from "./plantillas";

const money = (n: number): string => `$${Math.round(n).toLocaleString("es-AR")}`;
const grams = (g: number): string => `${Number.isInteger(g) ? g : String(g).replace(".", ",")} g`;

export const COMO_FUNCIONA: Plantilla = {
  id: "base-como-funciona",
  titulo: "Cómo funciona la asociación",
  categoria: "Asociación",
  texto: [
    "Hola [NOMBRE] 👋 Te cuento cómo funciona nuestra asociación:",
    "🤝 Somos una ONG, no un comercio: no vendemos nada. Te asociás y tu cultivo pasa a ser el de la ONG (cambiás la dirección de cultivo en tu REPROCANN).",
    "🌱 Cultivamos por vos, con los estándares que pide la ley: estudios PCR y análisis cromatográfico de cannabinoides.",
    "💳 Abonás una cuota mensual por adelantado, que cubre una cantidad de gramos por mes. No se cobra por gramo.",
    "🧬 Cada membresía incluye ciertas genéticas y, al hacer tu pedido, repartís los gramos entre ellas.",
    "📲 Elegís tu membresía la primera vez que entrás a tu portal de socio.",
    "¿Te paso las membresías disponibles? 😊",
  ].join("\n\n"),
};

/** Mensaje con las membresías que la ONG ofrece (con cuota cargada). Sin ninguna, undefined. */
export function membresiasPlantilla(plans: readonly Plan[]): Plantilla | undefined {
  const ofrecidos = offeredPlans(plans);
  if (ofrecidos.length === 0) return undefined;
  const bloques = ofrecidos.map((p) =>
    [`💎 *${p.nombre}*: ${grams(p.gramos)} por mes · ${money(p.cuota ?? 0)}`, ...p.beneficios.map((b) => `✅ ${b}`)].join("\n"),
  );
  return {
    id: "base-membresias",
    titulo: "Membresías",
    categoria: "Membresías y pagos",
    texto: ["[NOMBRE], estas son nuestras membresías 🌿", ...bloques, "💳 La cuota se abona por adelantado, cada mes. ¿Con cuál querés avanzar? 😊"].join("\n\n"),
  };
}

export function plantillasBase(plans: readonly Plan[]): Plantilla[] {
  const m = membresiasPlantilla(plans);
  return m ? [COMO_FUNCIONA, m] : [COMO_FUNCIONA];
}
