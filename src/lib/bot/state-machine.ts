import type { LeadStatus } from "@/lib/crm/types";
import type { Channel } from "@/lib/meta/types";
import type { Guide } from "@/lib/publico/guias";
import { COPY } from "./copy";
import { GUIDE_PREFIX, GUIDE_ROWS, guideMessage, isStaticState, nodeMessage } from "./flow";
import type { BotStateId } from "./flow.types";
import { optionIds, type OutMessage } from "./out-message";

export type BotEvent =
  | { kind: "option"; optionId: string }
  | { kind: "text"; text: string }
  | { kind: "intent"; intent: "humano" | "no_entendido" | "menu" };

export type Flujo = "asociacion" | "turno";

export type BotSession = {
  state: BotStateId;
  retries: number;
  consent: boolean;
  /** Solo datos no sensibles (p. ej. `flujo`). Los datos personales van al borrador vía efectos. */
  answers: Record<string, string>;
};

export type Effect =
  | { type: "consent"; kind: "datos_personales_salud" | "booking_whatsapp" }
  | { type: "draft"; field: string; value: string }
  | { type: "draft_summary" }
  | { type: "signing_link" };

export type BotOutcome = {
  session: BotSession;
  out: OutMessage[];
  effects: Effect[];
  handoff?: boolean;
  leadUpdate?: { status?: LeadStatus };
};

export type BotContext = { channel: Channel };

export const MAX_RETRIES = 2;

export const freshSession = (): BotSession => ({ state: "menu", retries: 0, consent: false, answers: {} });

/** Sesión nueva: estado menu + bienvenida, sin procesar evento. */
export function welcomeOutcome(): BotOutcome {
  return { session: freshSession(), out: [nodeMessage("menu")], effects: [] };
}

function toHandoff(session: BotSession): BotOutcome {
  return {
    session: { ...session, state: "handoff" },
    out: [{ body: COPY.handoff }],
    effects: [],
    handoff: true,
    leadUpdate: { status: "handoff" },
  };
}

/** Transición exitosa (resetea retries); envía el mensaje del destino. */
function go(session: BotSession, next: BotStateId, patch: Partial<BotSession> = {}, extra: Partial<BotOutcome> = {}): BotOutcome {
  return {
    session: { ...session, ...patch, state: next, retries: 0 },
    out: [nodeMessage(next)],
    effects: [],
    ...extra,
  };
}

function toMenu(session: BotSession): BotOutcome {
  return go(session, "menu", { answers: {} });
}

/** Mismo estado, mismo mensaje, retries sin cambios (botón viejo de otro estado). */
function resend(session: BotSession): BotOutcome {
  return { session: { ...session }, out: [nodeMessage(session.state)], effects: [] };
}

function retry(session: BotSession): BotOutcome {
  const retries = session.retries + 1;
  if (retries >= MAX_RETRIES) return toHandoff({ ...session, retries });
  return {
    session: { ...session, retries },
    out: [{ body: COPY.noEntendido }, nodeMessage(session.state)],
    effects: [],
  };
}

const CONSENT_KIND: Record<Flujo, "datos_personales_salud" | "booking_whatsapp"> = {
  asociacion: "datos_personales_salud",
  turno: "booking_whatsapp",
};

// `ctx` queda en el contrato para los pasos que dependen del canal (Tareas 8-10).
export function advance(session: BotSession, event: BotEvent, _ctx: BotContext): BotOutcome {
  // Ya atiende una persona: el bot no interviene.
  if (session.state === "handoff") return { session: { ...session, answers: { ...session.answers } }, out: [], effects: [] };

  // Intents globales, válidos en cualquier estado.
  if (event.kind === "intent" && event.intent === "humano") return toHandoff(session);
  if (event.kind === "intent" && event.intent === "menu") return toMenu(session);

  // Conversación cerrada: escribir de nuevo retoma desde la bienvenida.
  if (session.state === "fin") return toMenu(session);

  // Pasos a_* / t_* sin handler todavía (Tareas 8 y 9): vuelven al menú.
  if (!isStaticState(session.state)) return toMenu(session);

  if (event.kind !== "option") return retry(session);

  // Review Focus 1: un id que no pertenece al mensaje actual (botón viejo) no avanza ni suma reintento.
  if (!optionIds(nodeMessage(session.state)).includes(event.optionId)) return resend(session);

  const id = event.optionId;
  switch (session.state) {
    case "menu":
      // El bot solo crea el lead de handoff: el de asociación nace al firmar (web) y el de turno al reservar.
      if (id === "asociarme") return go(session, "asoc_estado");
      if (id === "otra_consulta") return toHandoff(session);
      return go(session, "guias");

    case "asoc_estado": {
      const flujo: Flujo = id === "activo" ? "asociacion" : "turno";
      return go(session, "consentimiento", { answers: { ...session.answers, flujo } });
    }

    case "consentimiento": {
      if (id === "no_acepto") return go(session, "fin", { consent: false });
      const flujo = session.answers.flujo as Flujo | undefined;
      if (flujo !== "asociacion" && flujo !== "turno") return toMenu(session);
      const next: BotStateId = flujo === "asociacion" ? "a_nombre" : "t_medico";
      return {
        session: { ...session, consent: true, state: next, retries: 0 },
        // El primer mensaje de cada flujo lo renderizan las Tareas 8 (a_*) y 10 (t_*).
        out: [],
        effects: [{ type: "consent", kind: CONSENT_KIND[flujo] }],
      };
    }

    case "guias": {
      const slug = id.slice(GUIDE_PREFIX.length) as Guide["slug"];
      if (!GUIDE_ROWS.some((r) => r.slug === slug)) return resend(session);
      return { session: { ...session, retries: 0 }, out: [guideMessage(slug)], effects: [] };
    }

    default:
      return resend(session);
  }
}
