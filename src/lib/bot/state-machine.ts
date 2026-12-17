import type { LeadStatus } from "@/lib/crm/types";
import type { Channel } from "@/lib/meta/types";
import type { Guide } from "@/lib/publico/guias";
import { COPY } from "./copy";
import { NOMBRE_CORTO, parseLista, plantilla } from "./datos-lista";
import type { ResolvedFaq } from "./faq-config";
import type { TopicId } from "./nlu";
import {
  ASOCIARME_ID, ASOC_STEPS, asocStep, asocStepsFor, CONSULTA_PREFIX, CONSULTAS_BTN, GUIDE_PREFIX, INICIO, MAS_TEMAS, OTRA_CONSULTA, temaMessage, GUIDE_ROWS, guideMessage, isStaticState, nodeMessage, NUEVO_ENLACE,
} from "./flow";
import type { BotStateId } from "./flow.types";
import { CORRECCION_GRUPOS, gruposFor, GRUPO_PREFIX, VOLVER_RESUMEN } from "./flows/asociacion";
import { optionIds, type OutMessage } from "./out-message";

export type BotEvent =
  | { kind: "option"; optionId: string }
  | { kind: "text"; text: string }
  | { kind: "intent"; intent: "humano" | "no_entendido" | "menu" }
  /** Pregunta en texto libre que corresponde a un tema del FAQ (ver `matchTopic`). */
  | { kind: "topic"; topic: TopicId };

export type Flujo = "asociacion" | "turno";

export type BotSession = {
  state: BotStateId;
  retries: number;
  consent: boolean;
  /** Solo datos no sensibles (p. ej. `flujo`). Los datos personales van al borrador vía efectos. */
  answers: Record<string, string>;
  /** ISO de la última persistencia (lo pone el runner). Sesiones viejas pueden no tenerlo. */
  touchedAt?: string;
  /** Solo la marca del cierre por inactividad: de qué estado se cerró (no sensible). El runner no la persiste. */
  closedFrom?: BotStateId;
  /** Candidata del intérprete a la espera de «sí/no» (¿quisiste decir…?). Solo la opción y su rótulo: no sensible. */
  pending?: { optionId: string; label: string; state: BotStateId; at: string };
  /** ISO del instante desde el cual el intérprete puede leer el historial (no sensible; lo marca el runner). */
  ctxSince?: string;
  /** Solo en `handoff`: el paso en que estaba el bot al derivar, para «Devolver al bot» y continuar desde ahí. Solo ids y claves no sensibles. */
  pausedFrom?: { state: BotStateId; retries: number; consent: boolean; answers: Record<string, string> };
};

export type Effect =
  | { type: "consent"; kind: "datos_personales_salud" | "booking_whatsapp" }
  | { type: "draft"; field: string; value: string }
  | { type: "draft_summary" }
  | { type: "signing_link" }
  /** Quiero asociarme: el runner (WhatsApp) busca si el teléfono ya es de un socio o tiene una solicitud abierta. */
  | { type: "check_applicant" };

export type BotOutcome = {
  session: BotSession;
  out: OutMessage[];
  effects: Effect[];
  handoff?: boolean;
  leadUpdate?: { status?: LeadStatus };
  /** Ya se escribió algo irreversible (p. ej. un turno reservado): el estado se guarda aunque falle el envío. */
  committed?: boolean;
  /** Turno reservado por el bot: ids para vincular la conversación a la bandeja. */
  booked?: { leadId?: string; contactId?: string };
};

/** `siteBase`: https://<host de la ONG>; sin él los mensajes salen sin enlace. */
export type BotContext = { channel: Channel; siteBase?: string | null; faq?: ResolvedFaq };

export const MAX_RETRIES = 2;

/** Estados en los que el bot espera una respuesta para seguir el trámite (aviso de inactividad y reinicio a las 4 h). */
export function isMidFlow(state: BotStateId): boolean {
  // a_firma no cuenta: el paciente está en la página web (el enlace dura 48 h) y el silencio es normal.
  return (
    (state === "asoc_estado" || state === "consentimiento" || state.startsWith("a_")) &&
    state !== "a_firma"
  );
}

/** Estados con reloj de inactividad (aviso a los 30 min, cierre 5 min después): cualquiera donde el bot espera respuesta.
 *  Quedan fuera handoff (atiende una persona) y fin (ya cerrado). A diferencia de isMidFlow, incluye menús, consultas y a_firma. */
export function esperaRespuesta(state: BotStateId): boolean {
  return state !== "handoff" && state !== "fin";
}

export const freshSession = (): BotSession => ({ state: "menu", retries: 0, consent: false, answers: {} });

/** Sesión nueva: estado menu + bienvenida, sin procesar evento. */
export function welcomeOutcome(channel: string): BotOutcome {
  return { session: freshSession(), out: [nodeMessage("menu", channel)], effects: [] };
}

/** Pasos de los que no tiene sentido volver a «continuar»: ya eran una derivación u oferta de persona. */
const SIN_RETOMAR = new Set<BotStateId>(["handoff", "ofrecer_humano", "otra_consulta"]);
/** Claves de `answers` que viajan en `pausedFrom` (no sensibles; sin `corrigiendo`, que es de un grupo de corrección en curso). */
const PAUSED_KEYS = ["flujo", "faltan", "tema", "ult"] as const;

export function toHandoff(session: BotSession, reply: string = COPY.handoff): BotOutcome {
  const answers = { ...session.answers };
  delete answers.corrigiendo; // no dejar un grupo de corrección viejo en una sesión derivada
  const pausedFrom = SIN_RETOMAR.has(session.state)
    ? undefined
    : {
        state: session.state,
        retries: 0,
        consent: session.consent,
        answers: Object.fromEntries(PAUSED_KEYS.filter((k) => typeof session.answers[k] === "string").map((k) => [k, session.answers[k]])),
      };
  return {
    session: { ...session, state: "handoff", answers, ...(pausedFrom ? { pausedFrom } : {}) },
    out: [{ body: reply }],
    effects: [],
    handoff: true,
    leadUpdate: { status: "handoff" },
  };
}

/** Transición exitosa (resetea retries); envía el mensaje del destino. */
/** Derivación a la reserva web: el enlace lleva a elegir profesional y horario, pagar y cargar la historia clínica. */
export function turnoWebMessage(siteBase: string | null): OutMessage {
  const base = { body: COPY.turno.web.body };
  return siteBase ? { ...base, link: { label: COPY.turno.web.cta, url: `${siteBase}/turnos` } } : { body: `${COPY.turno.web.body}\n\n${COPY.turno.web.sinEnlace}` };
}

function go(
  session: BotSession,
  next: BotStateId,
  channel: string,
  patch: Partial<BotSession> = {},
  extra: Partial<BotOutcome> = {},
): BotOutcome {
  return {
    session: { ...session, ...patch, state: next, retries: 0 },
    out: [nodeMessage(next, channel)],
    effects: [],
    ...extra,
  };
}

export function toMenu(session: BotSession, channel: string): BotOutcome {
  return go(session, "menu", channel, { answers: {}, consent: false });
}

/** Mismo estado, mismo mensaje, retries sin cambios (botón viejo de otro estado). */
function resend(session: BotSession, channel: string): BotOutcome {
  return { session: { ...session }, out: [nodeMessage(session.state, channel)], effects: [] };
}

/** Estados de menús y consultas: ahí, antes de derivar, se le pregunta a la persona si quiere hablar con alguien del equipo. */
const OFERTA_EN = new Set<BotStateId>(["menu", "consultas", "consulta_tema", "guias", "otra_consulta", "asoc_estado", "consentimiento"]);

/** «¿Querés que te derive con alguien del equipo?» (Sí = derivación; No = sigue con el bot desde el inicio). */
export function offerHuman(session: BotSession, channel: string, body: string = COPY.ofrecerHumano.atascado): BotOutcome {
  const node = nodeMessage("ofrecer_humano", channel);
  return { session: { ...session, state: "ofrecer_humano", retries: 0 }, out: [{ ...node, body }], effects: [] };
}

export function retry(session: BotSession, channel: string): BotOutcome {
  const retries = session.retries + 1;
  if (retries >= MAX_RETRIES) return OFERTA_EN.has(session.state) ? offerHuman(session, channel) : toHandoff({ ...session, retries });
  return {
    session: { ...session, retries },
    out: [{ body: COPY.noEntendido }, nodeMessage(session.state, channel)],
    effects: [],
  };
}

const CONSENT_KIND: Record<Flujo, "datos_personales_salud" | "booking_whatsapp"> = {
  asociacion: "datos_personales_salud",
  turno: "booking_whatsapp",
};

/** Retries consecutivos inválidos que derivan a una persona en los pasos de datos. */
export const ASOC_MAX_INVALID = 3;

/** Paso de texto de la asociación: valida, emite drafts y avanza; 3 inválidas seguidas -> handoff. */
function asocTextStep(session: BotSession, event: BotEvent, ctx: BotContext): BotOutcome {
  const step = asocStep(session.state)!;
  // Botón viejo: se vuelve a pedir el dato sin sumar reintento.
  if (event.kind === "option") return resend(session, ctx.channel);
  const r = event.kind === "text" ? step.parse(event.text) : ({ ok: false, error: COPY.noEntendido } as const);
  if (!r.ok) {
    const retries = session.retries + 1;
    if (retries >= ASOC_MAX_INVALID) return toHandoff({ ...session, retries });
    return {
      session: { ...session, retries },
      out: [{ body: r.error }, nodeMessage(session.state, ctx.channel)],
      effects: [],
    };
  }
  const effects: Effect[] = Object.entries(r.value).map(([field, value]) => ({ type: "draft", field, value }));
  // Corrigiendo un dato del resumen: solo se re-preguntan los pasos del grupo y se vuelve al resumen.
  const grupo = CORRECCION_GRUPOS.find((g) => g.id === session.answers.corrigiendo);
  if (grupo) {
    const next = grupo.pasos[grupo.pasos.indexOf(step.state) + 1];
    if (next) return { session: { ...session, state: next, retries: 0 }, out: [nodeMessage(next, ctx.channel)], effects };
    return backToResumen(session, effects);
  }
  const steps = asocStepsFor(ctx.channel);
  // Sesión que quedó en un paso que ya no se pide (médico, matrícula): sigue con el próximo que sí se pide.
  const idx = steps.findIndex((st) => st.state === step.state);
  const nextStep =
    idx >= 0
      ? steps[idx + 1]
      : ASOC_STEPS.slice(ASOC_STEPS.findIndex((st) => st.state === step.state) + 1).find((st) => steps.some((s) => s.state === st.state));
  if (nextStep) {
    return {
      session: { ...session, state: nextStep.state, retries: 0 },
      out: [nodeMessage(nextStep.state, ctx.channel)],
      effects,
    };
  }
  // Último dato: el runner arma el resumen desde el borrador (`buildResumen`).
  return {
    session: { ...session, state: "a_resumen", retries: 0 },
    out: [],
    effects: [...effects, { type: "draft_summary" }],
  };
}

/** Pasos de la lista que faltan: los de `answers.faltan` (ids, no sensibles) o todos los del canal. */
export function pasosPendientes(session: BotSession, channel: string) {
  const todos = asocStepsFor(channel);
  const ids = (session.answers.faltan ?? "").split(",").filter(Boolean);
  const pend = todos.filter((st) => ids.includes(st.state));
  return pend.length ? pend : todos;
}

/**
 * Todos los datos en un solo mensaje. Lo válido se guarda; lo inválido o faltante se vuelve a pedir (solo eso).
 * Con todo completo pasa al resumen «¿es correcta tu información?» (Confirmar / Corregir).
 */
function asocDatos(session: BotSession, event: BotEvent, ctx: BotContext): BotOutcome {
  if (event.kind === "option") return resend(session, ctx.channel); // botón viejo: se reenvía la lista, sin reintento
  const steps = asocStepsFor(ctx.channel);
  const pendientes = pasosPendientes(session, ctx.channel);
  const leido = event.kind === "text" ? parseLista(event.text, steps, pendientes) : null;
  if (!leido || leido.reconocidos === 0) {
    const retries = session.retries + 1;
    if (retries >= ASOC_MAX_INVALID) return toHandoff({ ...session, retries });
    return {
      session: { ...session, retries },
      out: [{ body: COPY.asoc.datos.sinEntender + plantilla(pendientes) }],
      effects: [],
    };
  }
  const effects: Effect[] = Object.values(leido.ok).flatMap((campos) =>
    Object.entries(campos!).map(([field, value]) => ({ type: "draft" as const, field, value })),
  );
  const guardados = steps.filter((st) => leido.ok[st.state]);
  const quedan = pendientes.filter((st) => !leido.ok[st.state]);
  if (quedan.length === 0) {
    const answers = { ...session.answers };
    delete answers.faltan;
    return {
      session: { ...session, state: "a_resumen", retries: 0, answers },
      out: [],
      effects: [...effects, { type: "draft_summary" }],
    };
  }
  const errores = quedan.filter((st) => leido.errores[st.state]);
  const partes: string[] = [];
  if (guardados.length) partes.push(COPY.asoc.datos.anotado(guardados.map((st) => NOMBRE_CORTO[st.state] ?? st.state)));
  if (errores.length) {
    partes.push([COPY.asoc.datos.revisar, ...errores.map((st) => `• *${NOMBRE_CORTO[st.state] ?? st.state}*: ${leido.errores[st.state]}`)].join("\n"));
  }
  partes.push(COPY.asoc.datos.faltan + plantilla(quedan));
  if (!guardados.length && session.retries + 1 >= ASOC_MAX_INVALID) return toHandoff({ ...session, retries: session.retries + 1 });
  return {
    // Sin avance real (todo inválido) cuenta reintento; con algo guardado se reinicia.
    session: {
      ...session,
      retries: guardados.length ? 0 : session.retries + 1,
      answers: { ...session.answers, faltan: quedan.map((st) => st.state).join(",") },
    },
    out: [{ body: partes.join("\n\n") }],
    effects,
  };
}

/** Vuelve al resumen (el runner lo arma desde el borrador) y limpia la corrección en curso. */
function backToResumen(session: BotSession, effects: Effect[] = []): BotOutcome {
  const answers = { ...session.answers };
  delete answers.corrigiendo;
  return {
    session: { ...session, state: "a_resumen", retries: 0, answers },
    out: [],
    effects: [...effects, { type: "draft_summary" }],
  };
}

function asocCorregir(session: BotSession, event: BotEvent, ctx: BotContext): BotOutcome {
  if (event.kind !== "option") return retry(session, ctx.channel);
  // Los ids se validan contra la lista del canal (en WhatsApp `grupo:telefono` es ajeno).
  if (!optionIds(nodeMessage("a_corregir", ctx.channel)).includes(event.optionId)) return resend(session, ctx.channel);
  if (event.optionId === VOLVER_RESUMEN) return backToResumen(session);
  const grupo = gruposFor(ctx.channel).find((g) => `${GRUPO_PREFIX}${g.id}` === event.optionId)!;
  return go(session, grupo.pasos[0], ctx.channel, { answers: { ...session.answers, corrigiendo: grupo.id } });
}

function asocResumen(session: BotSession, event: BotEvent, ctx: BotContext): BotOutcome {
  if (event.kind !== "option") return retry(session, ctx.channel);
  if (!optionIds(nodeMessage("a_resumen", ctx.channel)).includes(event.optionId)) return resend(session, ctx.channel);
  if (event.optionId === "corregir") return go(session, "a_corregir", ctx.channel);
  return {
    session: { ...session, state: "a_firma", retries: 0 },
    out: [],
    effects: [{ type: "signing_link" }],
  };
}

/** Link ya enviado: «Nuevo enlace» pide otro (el runner limita la tasa); texto cuenta reintento y deriva. */
function asocFirma(session: BotSession, event: BotEvent, ctx: BotContext): BotOutcome {
  if (event.kind !== "option") return retry(session, ctx.channel);
  if (event.optionId !== NUEVO_ENLACE) return resend(session, ctx.channel);
  return { session: { ...session, retries: 0 }, out: [], effects: [{ type: "signing_link" }] };
}

/** Anota el tema mostrado solo si ofrece «Quiero asociarme» (cambia las opciones que ve la persona); si no, lo limpia. */
function withTema(answers: Record<string, string>, tema: string): Record<string, string> {
  const next = { ...answers };
  if (tema === ASOCIARME_ID) next.tema = tema;
  else delete next.tema;
  return next;
}

/** Responde un tema del FAQ pedido en texto libre y deja la conversación en `consulta_tema` (con sus tres botones). */
export function topicOutcome(session: BotSession, topic: TopicId, ctx: BotContext): BotOutcome {
  // El mismo tema dos veces seguidas: no se repite la respuesta, se ofrece pasar con una persona.
  if (session.state === "consulta_tema" && session.answers.ult === topic) return offerHuman(session, ctx.channel);
  return {
    session: { ...session, state: "consulta_tema", retries: 0, answers: { ...withTema(session.answers, topic), ult: topic } },
    out: [temaMessage(topic, ctx.siteBase ?? null, ctx.faq)],
    effects: [],
  };
}

export function advance(session: BotSession, event: BotEvent, ctx: BotContext): BotOutcome {
  // Ya atiende una persona: el bot no interviene.
  if (session.state === "handoff") return { session: { ...session, answers: { ...session.answers } }, out: [], effects: [] };

  // Intents globales, válidos en cualquier estado.
  if (event.kind === "intent" && event.intent === "humano") return toHandoff(session);
  if (event.kind === "intent" && event.intent === "menu") return toMenu(session, ctx.channel);

  // Conversación cerrada: escribir de nuevo retoma desde la bienvenida.
  if (session.state === "fin") return toMenu(session, ctx.channel);

  if (session.state === "a_datos") return asocDatos(session, event, ctx);
  if (asocStep(session.state)) return asocTextStep(session, event, ctx);
  if (session.state === "a_resumen") return asocResumen(session, event, ctx);
  if (session.state === "a_corregir") return asocCorregir(session, event, ctx);
  if (session.state === "a_firma") return asocFirma(session, event, ctx);

  // Pasos t_* sin handler todavía (Tarea 9): vuelven al menú.
  if (!isStaticState(session.state)) return toMenu(session, ctx.channel);

  // Pregunta del FAQ en texto libre: solo desde el menú y las consultas (el runner no la emite en otros estados).
  if (event.kind === "topic") {
    return ["menu", "consultas", "consulta_tema", "guias"].includes(session.state) ? topicOutcome(session, event.topic, ctx) : resend(session, ctx.channel);
  }

  if (event.kind !== "option") return retry(session, ctx.channel);

  // «otra_consulta» en la bienvenida es el botón viejo de Consultas: mismo destino que el nuevo.
  if (session.state === "menu" && event.optionId === OTRA_CONSULTA) event = { kind: "option", optionId: CONSULTAS_BTN };

  // Review Focus 1: un id que no pertenece al mensaje actual (botón viejo) no avanza ni suma reintento.
  // En consulta_tema la lista anterior sigue tocable en WhatsApp: sus ids también valen.
  const valid = optionIds(nodeMessage(session.state, ctx.channel)).concat(
    session.state === "consulta_tema" ? optionIds(nodeMessage("consultas", ctx.channel)) : [],
  ).concat(session.state === "consulta_tema" && session.answers.tema === ASOCIARME_ID ? [ASOCIARME_ID] : []);
  if (!valid.includes(event.optionId)) return resend(session, ctx.channel);

  const id = event.optionId;
  switch (session.state) {
    case "menu":
      // El bot solo crea el lead de handoff: el de asociación nace al firmar (web) y el de turno al reservar.
      if (id === "asociarme") return go(session, "asoc_estado", ctx.channel, {}, { effects: [{ type: "check_applicant" }] });
      if (id === CONSULTAS_BTN) return go(session, "consultas", ctx.channel);
      return go(session, "guias", ctx.channel);

    case "consultas":
    case "consulta_tema": {
      if (id === OTRA_CONSULTA) return go(session, "otra_consulta", ctx.channel, { answers: withTema(session.answers, "") });
      if (id === INICIO) return toMenu(session, ctx.channel);
      if (id === MAS_TEMAS) return go(session, "consultas", ctx.channel, { answers: withTema(session.answers, "") });
      // «Quiero asociarme» tras «¿Cómo me asocio?»: arranca la asociación acá mismo, igual que desde el menú.
      if (id === ASOCIARME_ID) return go(session, "asoc_estado", ctx.channel, { answers: withTema(session.answers, "") }, { effects: [{ type: "check_applicant" }] });
      // Tema elegido (solo desde la lista): una sola respuesta, con los tres botones.
      return {
        session: { ...session, state: "consulta_tema", retries: 0, answers: withTema(session.answers, id.slice(CONSULTA_PREFIX.length)) },
        out: [temaMessage(id.slice(CONSULTA_PREFIX.length), ctx.siteBase ?? null, ctx.faq)],
        effects: [],
      };
    }

    case "asoc_estado": {
      const flujo: Flujo = id === "activo" ? "asociacion" : "turno";
      const o = go(session, "consentimiento", ctx.channel, { answers: { ...session.answers, flujo } });
      // Sin REPROCANN: se explica el próximo paso (consulta médica) antes de pedir el consentimiento.
      return flujo === "turno" ? { ...o, out: [{ body: COPY.sinReprocann(ctx.faq?.plazo) }, ...o.out] } : o;
    }

    case "consentimiento": {
      if (id === "no_acepto") return go(session, "fin", ctx.channel, { consent: false });
      const flujo = session.answers.flujo as Flujo | undefined;
      if (flujo !== "asociacion" && flujo !== "turno") return toMenu(session, ctx.channel);
      // Turno: toda la reserva (profesional, horario, pago e historia clínica) se hace en el flujo web, para que el turno
      // llegue completo al equipo. El bot no crea turnos: deriva con el enlace y cierra.
      if (flujo === "turno") {
        return {
          session: { ...session, consent: true, state: "fin", retries: 0, answers: {} },
          out: [turnoWebMessage(ctx.siteBase ?? null)],
          effects: [{ type: "consent", kind: CONSENT_KIND[flujo] }],
        };
      }
      const next: BotStateId = "a_datos";
      return {
        session: { ...session, consent: true, state: next, retries: 0 },
        // Primer mensaje del flujo de asociación.
        out: [nodeMessage("a_datos", ctx.channel)],
        effects: [{ type: "consent", kind: CONSENT_KIND[flujo] }],
      };
    }

    case "otra_consulta":
      if (id === "otra_equipo") return toHandoff(session, COPY.consultas.derivada);
      if (id === "otra_temario") return go(session, "consultas", ctx.channel);
      return toMenu(session, ctx.channel);

    case "ofrecer_humano":
      if (id === "humano_si") return toHandoff(session);
      // «No»: sigue con el bot desde la bienvenida (sin datos de la conversación anterior).
      return { ...toMenu(session, ctx.channel), out: [{ body: COPY.ofrecerHumano.sigue }, nodeMessage("menu", ctx.channel)] };

    case "guias": {
      const slug = id.slice(GUIDE_PREFIX.length) as Guide["slug"];
      if (!GUIDE_ROWS.some((r) => r.slug === slug)) return resend(session, ctx.channel);
      return { session: { ...session, retries: 0 }, out: [guideMessage(slug, ctx.siteBase ?? null)], effects: [] };
    }

    default:
      return resend(session, ctx.channel);
  }
}
