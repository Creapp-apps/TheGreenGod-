// Semáforo de la bandeja: de un vistazo, qué hace falta de nosotros en cada chat. Lógica pura.
//   rojo     → te necesita: la persona escribió y nadie del equipo respondió, o el bot no contestó.
//   amarillo → en curso: atiende el bot, o ya respondimos y esperamos a la persona.
//   verde    → resuelto: ya es socio o está en el tablero de Incorporación.
//   gris     → frío: más de 24 h sin movimiento y sin nada pendiente de nuestra parte.
import type { ConversationItem } from "./items";
import { STEP_LABEL } from "@/lib/incorporacion/labels";

export const SEMAFORO_COLORS = ["rojo", "amarillo", "verde", "gris"] as const;
export type SemaforoColor = (typeof SEMAFORO_COLORS)[number];

export const SEMAFORO_LABEL: Record<SemaforoColor, string> = {
  rojo: "Te necesita",
  amarillo: "En curso",
  verde: "Resuelto",
  gris: "Frío",
};

export type Semaforo = { color: SemaforoColor; reason: string };

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Si el bot atiende y la persona escribió hace más de esto sin respuesta, algo falló: rojo. */
const BOT_SILENT_MS = 10 * MIN;
const COLD_MS = 24 * HOUR;

/** «hace 5 min», «hace 3 h», «hace 2 días». */
export function ago(ms: number): string {
  const m = Math.max(0, Math.floor(ms / MIN));
  if (m < 1) return "hace instantes";
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} días`;
}

export function semaforo(c: ConversationItem, now: number): Semaforo {
  const lastMsg = c.last_message_at ? new Date(c.last_message_at).getTime() : null;
  const lastIn = c.last_inbound_at ? new Date(c.last_inbound_at).getTime() : null;
  // Escribió la persona (y nadie le respondió después) si su último mensaje es el último del hilo.
  const waitingOnUs = lastIn !== null && (lastMsg === null || lastIn >= lastMsg);
  const waited = lastIn !== null ? now - lastIn : 0;
  const idle = lastMsg ?? lastIn;

  if (c.converted_member_id || c.lead_status === "socio") return { color: "verde", reason: "Ya es socio/a" };
  if (c.onboarding_step) return { color: "verde", reason: `En incorporaciones · ${STEP_LABEL[c.onboarding_step] ?? c.onboarding_step}` };

  const taken = c.handled_by === "human" || c.lead_status === "handoff";
  if (c.needs_attention) return { color: "rojo", reason: "Derivado al equipo, sin responsable" };
  if (waitingOnUs && taken) return { color: "rojo", reason: `Esperando tu respuesta ${ago(waited)}` };
  if (waitingOnUs && waited > BOT_SILENT_MS) return { color: "rojo", reason: `Sin respuesta ${ago(waited)}: el bot no contestó` };

  if (idle !== null && now - idle > COLD_MS) return { color: "gris", reason: `Sin movimiento ${ago(now - idle)}` };

  if (taken) return { color: "amarillo", reason: "Respondimos: esperando a la persona" };
  return { color: "amarillo", reason: "El bot está atendiendo" };
}
