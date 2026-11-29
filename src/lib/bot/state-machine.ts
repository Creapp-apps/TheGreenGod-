import type { LeadClassification, LeadStatus } from "@/lib/crm/types";
import { getNode } from "./flow";
import type { BotStateId } from "./flow.types";

export type BotEvent =
  | { kind: "option"; optionId: string }
  | { kind: "text"; text: string }
  | { kind: "intent"; intent: "humano" | "no_entendido" };

export type BotSession = {
  state: BotStateId;
  retries: number;
  consent: boolean;
  answers: Record<string, string>;
};

export type BotOutcome = {
  session: BotSession;
  reply: string | null;
  leadUpdate?: { status?: LeadStatus; classification?: LeadClassification };
  storeSensitive?: { kind: string; value: string };
  handoff?: boolean;
  needsConsent?: boolean;
};

export const MAX_RETRIES = 2;

const HANDOFF_REPLY = "En un momento te atiende una persona del equipo.";
const TERMINAL: BotStateId[] = ["handoff", "seguimiento", "fin"];

function toHandoff(session: BotSession, extra: Partial<BotOutcome> = {}): BotOutcome {
  return {
    session: { ...session, state: "handoff" },
    reply: HANDOFF_REPLY,
    handoff: true,
    leadUpdate: { status: "handoff" },
    ...extra,
  };
}

function retry(session: BotSession): BotOutcome {
  const retries = session.retries + 1;
  if (retries >= MAX_RETRIES) return toHandoff({ ...session, retries });
  return {
    session: { ...session, retries },
    reply: `No te entendí. ${getNode(session.state).prompt}`,
  };
}

/** Transición exitosa hacia `next` (resetea retries) con los efectos propios del destino. */
function go(
  session: BotSession,
  next: BotStateId,
  patch: Partial<BotSession> = {},
  extra: Partial<BotOutcome> = {},
): BotOutcome {
  const base: BotSession = { ...session, ...patch, state: next, retries: 0 };
  if (next === "handoff") return toHandoff(base, extra);
  return { session: base, reply: getNode(next).prompt, ...extra };
}

export function advance(session: BotSession, event: BotEvent): BotOutcome {
  const node = getNode(session.state);

  // Estados terminales primero: ya atiende una persona / conversación cerrada.
  if (TERMINAL.includes(session.state)) {
    if (event.kind === "intent" && event.intent === "humano" && session.state !== "handoff") {
      return toHandoff(session);
    }
    return { session: { ...session, answers: { ...session.answers } }, reply: null };
  }

  if (event.kind === "intent" && event.intent === "humano") return toHandoff(session);

  // Guard de consentimiento: nunca procesar ni re-pedir datos sensibles sin consentimiento previo.
  if (node.sensitive && !session.consent) {
    return {
      session: { ...session, state: "consentimiento", retries: 0 },
      reply: getNode("consentimiento").prompt,
      needsConsent: true,
    };
  }

  if (event.kind === "intent") return retry(session);

  if (event.kind === "text") {
    const text = event.text.trim();
    const first = node.options?.[0];
    // Nodos que recolectan texto libre: salud (sensible) y provincia.
    if (node.collects && text && first) {
      if (node.sensitive) {
        return go(session, first.next, {}, { storeSensitive: { kind: node.collects, value: text } });
      }
      return go(session, first.next, { answers: { ...session.answers, [node.collects]: text } });
    }
    return retry(session);
  }

  const opt = node.options?.find((o) => o.id === event.optionId);
  if (!opt) return retry(session);

  switch (session.state) {
    case "menu":
      return go(
        session,
        opt.next,
        { answers: { ...session.answers, motivo: opt.id } },
        opt.next === "consentimiento" ? { leadUpdate: { status: "calificando" } } : {},
      );
    case "consentimiento":
      return go(session, opt.next, { consent: opt.id === "acepto" });
    case "salud":
      return go(session, opt.next, {}, { storeSensitive: { kind: "salud", value: opt.label } });
    case "primera_o_renovacion":
      return go(session, opt.next, { answers: { ...session.answers, tipo: opt.id } });
    case "clasificacion":
      return opt.id === "calificado"
        ? go(session, opt.next, {}, { leadUpdate: { status: "calificado", classification: "calificado" } })
        : go(session, opt.next, {}, { leadUpdate: { status: "en_seguimiento", classification: "falta_requisito" } });
    default:
      return go(session, opt.next);
  }
}
