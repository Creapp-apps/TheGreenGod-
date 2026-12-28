import { notifyPush } from "@/lib/push/send";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { withConversationLock } from "./conversation-lock";
import { findApplicantByPhone } from "@/lib/asociacion/solicitante";
import { createSigningToken, findExistingApplicant, readDraft, saveDraftField } from "@/lib/asociacion/borrador";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { getOngTextVars } from "@/lib/brand/ong-text";
import { getTenantSiteBase } from "@/lib/platform/tenants";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendMessageForTenant } from "@/lib/meta/send-for-tenant";
import { CHANNEL_SOURCE, type Channel } from "@/lib/meta/types";
import { resolveContactId } from "@/lib/socios/contacts";
import type { LeadStatus } from "@/lib/crm/types";
import type { TablesUpdate } from "@/types/database.types";
import { COPY } from "./copy";
import { CONTEXT_STATES, loadRecentContext, recentOutTexts } from "./context";
import { coalesceBurst } from "./burst";
import { interpretTurn, maskSensitive, type ContextLine, type InterpretResult } from "./interpreter";
import { loadInterpreterSettings } from "./interpreter-config";
import { buildKnowledgeBase } from "./knowledge-base";
import { mergeTemaRespuesta, planInterpretation, respuestaConEnlace, withBridge, type InterpretPlan } from "./interpreter-flow";
import { confirmMessage, isStalePending, resolvePending } from "./pending";
import { loadBotFaq } from "./faq-data";
import { ASOCIARME_ID, asocStep, asocStepsFor, CONSULTA_PREFIX, guideMessage, nodeMessage, nodeOptions, temaMessage } from "./flow";
import { aTextoConRotulos, plantilla, tieneRotulos } from "./datos-lista";
import { extraerDatos } from "./datos-extractor";
import { isBotStateId, type BotOption, type BotStateId } from "./flow.types";
import { buildResumen } from "./flows/asociacion";
import { describeBusinessHours, isWithinBusinessHours, type BusinessHours } from "./hours";
import { classifyDeterministic, classifyReply, detectGlobalIntent, isPing, matchAyudaDato, declaraReprocannActivo, preguntaDispensa, quiereAsociarse, matchTopic, matchQuestionTopic, dificultadCultivo, normalize, splitQuestion, matchTopics, type TopicId } from "./nlu";
import { fillOutMessage, renderPlainText, type OutMessage } from "./out-message";
import {
  advance,
  freshSession,
  isMidFlow,
  esperaRespuesta,
  pasosPendientes,
  offerHuman,
  toHandoff,
  welcomeOutcome,
  type BotEvent,
  type BotOutcome,
  type BotSession,
} from "./state-machine";

// Cliente de datos de UNA ONG: el bot nunca recibe un cliente sin tenant (ver runBot).
type Db = TenantDb;

export type RunnerDeps = {
  db: Db;
  now: () => Date;
  /** Base https://<host de la ONG> para los enlaces; null = sin enlaces. Sin inyectar se resuelve por tenantId. */
  siteBase: string | null;
  /** Cuándo llegó el mensaje al webhook (antes de esperar ráfaga o lock). Sin él no se detectan números viejos. */
  receivedAt: Date;
  /** Llegó un adjunto (foto, documento...) junto al texto que se procesa: se reconoce una vez, sin tapar la respuesta al texto. */
  adjuntoAck?: boolean;
};

/** Un número suelto a menos de esto de mostrar el consentimiento se confirma antes de registrar la decisión. */
const CONFIRM_FAST_MS = 8_000;
const NUMERO_SUELTO = /^\s*(\d{1,2})[.)]?\s*$/;

const WINDOW_MS = 24 * 3600_000;
/** Un mensaje idéntico a uno enviado hace menos que esto es un doble toque: no se repite. */
const REPETIDO_MS = 20_000;
/** Aviso de «solo texto» (adjuntos): uno cada tanto, no uno por archivo. */
const SOLO_TEXTO_FRENO_MS = 5 * 60_000;
const NLU_TIMEOUT_MS = 8_000;
const CONSENT_TEXT_VERSION = "v1";
const signingPath = (base: string) => `${base}/asociarme/firmar/`;

/** Una sesión a medias sin tocar por más de esto se reinicia al volver a escribir. */
const SESSION_TTL_MS = 4 * 3600_000;

/** Respuestas cortas al aviso de inactividad (texto normalizado): repiten la pregunta sin avanzar. */
const AFIRMACIONES = new Set([
  "si", "sii", "siii", "aca", "aqui", "estoy", "estoy aca", "estoy aqui", "presente", "ok", "dale", "hola",
]);

/**
 * Plazo compartido del intérprete: una sola llamada al modelo por turno (8 s, dentro de interpretTurn) más, como
 * mucho, 2 s para armar su contexto (historial y nombre de la ONG). Si el contexto tarda, se sigue sin historial;
 * si el modelo falla, NO se llama a otro LLM: se clasifica solo con la capa determinista.
 */
const INTERPRET_CONTEXT_TIMEOUT_MS = 2_000;

async function withDeadline<T>(p: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((resolve) => (timer = setTimeout(() => resolve(fallback), INTERPRET_CONTEXT_TIMEOUT_MS)))]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Clasificación sin LLM (respaldo cuando el intérprete no resolvió): determinista + palabras clave de FAQ. */
function classifyOffline(text: string, options: BotOption[]): BotEvent {
  const topic = matchTopic(text);
  return classifyDeterministic(text, options) ?? (topic ? { kind: "topic", topic } : NO_ENTENDIDO);
}

/** Pasos de la asociación donde el modelo nunca interviene (salud o confirmaciones): el diagnóstico y los de botones. */
const INTERPRETER_BLOCKED_STATES = new Set<BotStateId>(["a_corregir", "a_firma", "a_resumen"]);

const NO_ENTENDIDO: BotEvent = { kind: "intent", intent: "no_entendido" };

/** Estados cuyo mensaje tiene botones/lista: el texto libre pasa por el NLU acotado. */
const BUTTON_STATES = new Set<BotStateId>([
  "menu", "asoc_estado", "consentimiento", "guias", "consultas", "consulta_tema", "otra_consulta", "ofrecer_humano", "a_resumen", "a_corregir", "a_firma",
]);

/** Estados donde el texto libre puede ser una pregunta del FAQ (en el resto el texto es un dato o una opción puntual). */
const TOPIC_STATES = new Set<BotStateId>(["menu", "consultas", "consulta_tema", "guias"]);

/** Un mensaje así de largo suele traer varias consultas juntas: se ofrece una persona en lugar de contestar una sola. */
const LARGO_MIN = 200;

/** Pasos donde el bot espera un dato libre: una pregunta del FAQ se responde sin perder el paso. El diagnóstico queda afuera (dato de salud). */
const isDataStep = (s: BotStateId): boolean => ((s.startsWith("a_") && asocStep(s) !== undefined) || s === "a_datos");

/** Únicas claves de `answers` que se persisten (nunca datos de la asociación). */
// `faltan`: ids de los pasos que aún faltan en la lista de datos (no sensible).
/** Si el menú se mostró hace menos que esto, un saludo suelto no lo repite. */
const MENU_RECIENTE_MS = 2 * 60_000;

const ANSWER_KEYS: readonly string[] = ["flujo", "corrigiendo", "faltan", "tema", "ult"];

type Conv = {
  id: string;
  channel: Channel;
  external_id: string;
  contact_name: string | null;
  last_inbound_at: string | null;
  bot_active: boolean;
  handled_by: "bot" | "human";
  bot_state: string | null;
  contact_id: string | null;
  lead_id: string | null;
  bot_waiting_since: string | null;
  bot_nudged_at: string | null;
};

const CONV_COLS =
  "id, channel, external_id, contact_name, last_inbound_at, bot_active, handled_by, bot_state, contact_id, lead_id, bot_waiting_since, bot_nudged_at";

/** Config de horario; sin fila (o con error) => null => siempre abierto. */
async function loadBusinessHours(db: Db): Promise<BusinessHours | null> {
  try {
    const { data } = await db.from("business_settings").select("value").eq("key", "business_hours").maybeSingle();
    const v = (data as { value?: BusinessHours } | null)?.value;
    if (!v || typeof v.tz !== "string" || !v.days) return null;
    new Intl.DateTimeFormat(undefined, { timeZone: v.tz }); // tz inválida => RangeError => null
    return v;
  } catch {
    return null;
  }
}

const outOfHoursReply = (cfg: BusinessHours) =>
  `Gracias. En este momento estamos fuera del horario de atención (${describeBusinessHours(cfg)}). ` +
  "Una persona de nuestro equipo retomará tu caso dentro del horario de atención y se pondrá en contacto con vos.";

function parseSession(raw: string | null): BotSession | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as BotSession;
    // Un estado que ya no existe (p. ej. una reserva de turno por chat que quedó a medias: ahora se reserva solo en la web) se
    // trata como sin sesión: la persona vuelve a la bienvenida en vez de quedar trabada en un paso que nadie atiende.
    return s && typeof s.state === "string" && isBotStateId(s.state) ? { ...s, answers: s.answers ?? {} } : null;
  } catch {
    return null;
  }
}

/** Lo único que se guarda en `bot_state`: sin datos de la asociación (van al borrador). */
function toStored(s: BotSession, touchedAt: string): BotSession {
  const answers: Record<string, string> = {};
  for (const k of ANSWER_KEYS) if (typeof s.answers[k] === "string") answers[k] = s.answers[k];
  const stored: BotSession = { state: s.state, retries: s.retries, consent: s.consent, answers, touchedAt };
  // La candidata pendiente solo sobrevive si no venció; ctxSince es una marca de tiempo no sensible.
  if (s.pending && !isStalePending(s, new Date(touchedAt))) stored.pending = s.pending;
  if (typeof s.ctxSince === "string") stored.ctxSince = s.ctxSince;
  // De dónde venía el bot al derivar: solo mientras la sesión sigue en handoff y con un paso válido.
  if (s.state === "handoff" && s.pausedFrom && isBotStateId(s.pausedFrom.state)) stored.pausedFrom = s.pausedFrom;
  return stored;
}

/** A medias y sin tocar por más de 4 h. Sin `touchedAt` (o inválido) nunca vence. */
function isExpired(s: BotSession, now: Date): boolean {
  if (!isMidFlow(s.state) || !s.touchedAt) return false;
  const t = Date.parse(s.touchedAt);
  return Number.isFinite(t) && now.getTime() - t > SESSION_TTL_MS;
}

/** NLU acotado: si tarda o falla, cuenta como "no entendido". */
async function classifyBounded(text: string, options: BotOption[], tenantId: string, topics = false): Promise<BotEvent> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getOngTextVars(tenantId).then((ong) => classifyReply({ text, options, tenantId, ongName: ong.name, topics })),
      new Promise<BotEvent>((resolve) => {
        timer = setTimeout(() => resolve(NO_ENTENDIDO), NLU_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return NO_ENTENDIDO;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const toOptions = (m: OutMessage): BotOption[] => (m.buttons ?? m.list?.rows ?? []).map((o) => ({ id: o.id, label: o.title }));

/** El link de firma nunca se guarda en la bandeja: el token es de un solo uso y solo del paciente. */
function inboxText(m: OutMessage, siteBase: string | null): string {
  if (siteBase && m.link?.url.startsWith(signingPath(siteBase))) return renderPlainText({ ...m, link: { ...m.link, url: `${signingPath(siteBase)}…` } });
  return renderPlainText(m);
}

/** Un mensaje a la vez por conversación: las ráfagas de webhooks no pisan el estado unas de otras. */
export async function runBot(
  tenantId: string,
  conversationId: string,
  inboundText: string | null,
  optionId?: string | null,
  deps: Partial<RunnerDeps> = {},
  inboundMessageId: string | null = null,
): Promise<void> {
  if (deps.db && deps.db.tenantId !== tenantId) throw new Error("runBot: el cliente de datos no es de la ONG indicada");
  const db = deps.db ?? getTenantDb(tenantId);
  await withConversationLock(db, conversationId, () => runBotUnlocked(tenantId, conversationId, inboundText, optionId, { ...deps, db }, inboundMessageId));
}

async function runBotUnlocked(
  tenantId: string,
  conversationId: string,
  inboundText: string | null,
  optionId?: string | null,
  deps: Partial<RunnerDeps> = {},
  inboundMessageId: string | null = null,
): Promise<void> {
  // La ONG sale de la conversación resuelta por el webhook, nunca de texto del usuario. Un cliente inyectado
  // tiene que ser de ESA ONG: si no, se rechaza (el bot no corre con un cliente sin tenant o de otra ONG).
  if (deps.db && deps.db.tenantId !== tenantId) throw new Error("runBot: el cliente de datos no es de la ONG indicada");
  const db = deps.db ?? getTenantDb(tenantId);
  const now = deps.now ?? (() => new Date());
  const siteBase = deps.siteBase !== undefined ? deps.siteBase : await getTenantSiteBase(tenantId);

  const { data, error } = await db.from("conversations").select(CONV_COLS).eq("id", conversationId).single();
  if (error || !data) throw new Error(`runBot: conversación no encontrada (${error?.message ?? "sin data"})`);
  const conv = data as Conv;

  if (!conv.bot_active || conv.handled_by === "human") return;

  let text = inboundText?.trim() ? inboundText : null;
  // Conversación cerrada (`fin`): escribir de nuevo arranca una sesión nueva, igual que sin sesión. Así una pregunta («¿cuánto sale?»)
  // se responde directo en vez de repetir «Quedamos a disposición» (un audio) o mandar la bienvenida sin leer lo que preguntó.
  const storedRaw = parseSession(conv.bot_state);
  const stored = storedRaw?.state === "fin" ? null : storedRaw;
  const base = stored ?? freshSession();

  // Lista de datos con una pregunta mezclada al final («…Buenos Aires / Me gustaría saber el costo mensual»): los datos se
  // procesan como siempre y la pregunta se responde aparte. Sin esto, la pregunta tapaba la lista y se perdían los datos.
  let preguntaMixta: TopicId | null = null;
  if (stored?.state === "a_datos" && text && !optionId) {
    const split = splitQuestion(text);
    if (split) {
      text = split.datos;
      preguntaMixta = split.topic;
    }
  }

  // Intérprete contextual: el flag se lee una sola vez por mensaje y solo con texto libre (los toques de botón no lo miran).
  let interpOnMemo: boolean | undefined;
  let conversationalMemo = false;
  let settingsRead = false;
  // Una sola lectura de la config por turno: da el flag del intérprete y el modo conversacional (sub-flag).
  const interpOn = async () => {
    if (!settingsRead) {
      settingsRead = true;
      const st = await loadInterpreterSettings(db);
      interpOnMemo = st.enabled;
      conversationalMemo = st.enabled && st.conversational;
    }
    return interpOnMemo!;
  };

  // Candidata pendiente («¿quisiste decir…?»): se resuelve ANTES que cualquier otro manejo del texto (un «1»/«2» solo
  // significa Sí/No mientras hay una viva). Con el flag apagado el texto no la toca (camino de siempre: vence sola).
  const pendingLive = !!stored?.pending && (optionId ? true : text ? await interpOn() : false);
  // Solo en estados de contexto: una candidata de otro estado se ignora (y se limpia).
  const pendingRes =
    pendingLive && CONTEXT_STATES.has(base.state) ? resolvePending(base, { optionId, text }, now()) : ({ kind: "ignore" } as const);
  // La candidata nunca sobrevive al mensaje que la resuelve (o la ignora): `prev` ya no la trae.
  const prev: BotSession = { ...base };
  if (pendingLive) delete prev.pending;

  // Respondió después del aviso de inactividad (con lo que sea: texto, audio, foto...): se limpia el aviso
  // antes de todo, así el cierre por inactividad no lo alcanza aunque después falle el envío o no se persista.
  const nudged = !!conv.bot_nudged_at;
  if (nudged) {
    try {
      const { error: ne } = await db
        .from("conversations")
        .update({ bot_nudged_at: null, bot_waiting_since: now().toISOString() })
        .eq("id", conv.id)
        // compare-and-set: no pisa lo que haya reclamado el cron de inactividad (cierre)
        .not("bot_nudged_at", "is", null);
      if (ne) console.error("[bot] no se pudo limpiar el aviso de inactividad");
    } catch {
      console.error("[bot] no se pudo limpiar el aviso de inactividad");
    }
  }

  // Respuestas por ONG (FAQ): una sola lectura por turno, compartida por la base del intérprete y el render del tema.
  let faqP: ReturnType<typeof loadBotFaq> | undefined;
  const getFaq = () => (faqP ??= loadBotFaq(db));

  /** Mensaje del estado actual. */
  // En a_firma el enlace ya está en la conversación: ante una pregunta no se reenvía el aviso («Ya te enviamos el enlace…») pegado a cada respuesta.
  const renderCurrent = async (): Promise<OutMessage[]> => {
    if (prev.state === "a_firma" && text && !optionId) return [];
    // Lista de datos a medias: se repite solo lo que falta, no la plantilla entera (que parece pedir todo de nuevo).
    if (prev.state === "a_datos" && prev.answers.faltan) {
      const pend = pasosPendientes(prev, conv.channel);
      if (pend.length) return [{ body: COPY.asoc.datos.faltan + plantilla(pend) }];
    }
    return [nodeMessage(prev.state, conv.channel)];
  };

  // Números sueltos en pasos con botones: «2» solo vale para la pregunta que el paciente tenía a la vista.
  // - Si llegó ANTES de que el bot mostrara la pregunta actual (touchedAt), respondía a la anterior: no se toma.
  // - Si llegó a segundos del consentimiento (no alcanza a leerlo), se confirma antes de registrar la decisión.
  const nowIso0 = now().toISOString();
  const soloNumero = !optionId && text && BUTTON_STATES.has(prev.state) ? NUMERO_SUELTO.exec(text)?.[1] : undefined;
  const recibidoMs = deps.receivedAt?.getTime();
  const turnoMs = prev.touchedAt ? Date.parse(prev.touchedAt) : NaN;
  const hayTiempos = soloNumero !== undefined && recibidoMs !== undefined && Number.isFinite(turnoMs);
  const numeroViejo = hayTiempos && recibidoMs! < turnoMs;
  const opcionApurada =
    hayTiempos && !numeroViejo && prev.state === "consentimiento" && !stored?.pending && recibidoMs! - turnoMs < CONFIRM_FAST_MS
      ? toOptions(nodeMessage("consentimiento", conv.channel))[Number(soloNumero) - 1]
      : undefined;

  // ------------------------------------------------------------------ evento -> outcome
  let outcome: BotOutcome;
  let readOnly = false; // respuesta sin cambios de estado (mensaje sin texto)
  let ctxReset = false; // sesión vencida y reiniciada: el historial del intérprete arranca de nuevo
  let bridge: string | undefined; // puente del intérprete, antepuesto a la respuesta normal
  let respuestaTema: string | undefined; // respuesta conversacional del intérprete para un tema (se fusiona con el mensaje fijo)

  /**
   * Consulta al intérprete (solo estados sin datos de la persona). El historial nunca cruza un paso de datos:
   * se lee desde `ctxSince` (o `touchedAt` en sesiones viejas); sin ninguno de los dos no se lee nada.
   */
  const interpret = async (options: BotOption[], dataStep = false): Promise<InterpretResult | null> => {
    try {
      const since = prev.ctxSince ?? prev.touchedAt;
      // En paralelo: el plazo extra total es ≤ 2 s (cada lectura con su propio withDeadline).
      const ongP = getOngTextVars(tenantId);
      // Modo conversacional: solo en estados de contexto (nunca en pasos de datos). Si algo falla, sin base => sin respuesta.
      const baseP: Promise<string | undefined> =
        conversationalMemo && !dataStep && CONTEXT_STATES.has(prev.state)
          ? withDeadline(
              Promise.all([getFaq(), ongP]).then(([faq, o]) => buildKnowledgeBase(faq, o)).catch(() => undefined),
              undefined as string | undefined,
            )
          : Promise.resolve(undefined);
      const [history, ong, base] = await Promise.all([
        stored && !dataStep && CONTEXT_STATES.has(prev.state) && since
          ? withDeadline(loadRecentContext(db, conv.id, 6, since), [] as ContextLine[])
          : Promise.resolve([] as ContextLine[]),
        withDeadline(ongP, { name: "la ONG", legalName: null, email: null, phone: null, address: null }),
        baseP,
      ]);
      return await interpretTurn({
        text: text!, state: prev.state, options, topics: true, history, tenantId, ongName: ong.name, dataStep,
        lastBotBody: history.findLast((l) => l.from === "bot")?.text, base,
      });
    } catch {
      return null; // cualquier falla = camino de siempre
    }
  };
  const planFor = async (r: InterpretResult | null, options: BotOption[]): Promise<InterpretPlan | null> =>
    r ? await planInterpretation(conversationalMemo ? r : { ...r, respuesta: undefined }, { prev, options, channel: conv.channel, nowIso: now().toISOString(), isNew: !stored, renderCurrent, keywordTopic: text ? matchTopic(text) : null }) : null;

  // Mensaje largo (varias consultas juntas) en menús/consultas: no se contesta de a una palabra clave; se ofrece pasar con una persona.
  const mensajeLargo = !optionId && !!text && text.length >= LARGO_MIN && TOPIC_STATES.has(prev.state) && !detectGlobalIntent(text);
  if (mensajeLargo) {
    outcome = offerHuman(prev, conv.channel, COPY.ofrecerHumano.largo);
  } else if (!stored) {
    // Sesión nueva: bienvenida sin procesar el evento; salvo un pedido de humano, que escala de una.
    // Una pregunta del FAQ en el primer mensaje («cuánto cuesta», «hacen reprocann») se responde directo.
    const menuOptions = nodeOptions("menu", conv.channel);
    const det = text && (await interpOn()) ? classifyDeterministic(text, menuOptions) : null;
    // Un saludo («Buenas», «Hola!») como primer mensaje (o llegado antes de que se guarde la sesión) no va al intérprete:
    // sería «fuera de tema» y la persona recibiría el «Te entiendo…» antes de la bienvenida.
    const saludo = !!text && isPing(text);
    const plan = text && interpOnMemo && !det && !saludo ? await planFor(await interpret(menuOptions), menuOptions) : null;
    if (plan && "outcome" in plan) {
      outcome = plan.outcome;
    } else {
      // Con el intérprete activo no hay segundo LLM: si no resolvió, solo capa determinista.
      const first =
        plan?.event ?? det ?? (!text ? null : interpOnMemo ? classifyOffline(text, menuOptions) : await classifyBounded(text, menuOptions, tenantId, true));
      const ctx = { channel: conv.channel, siteBase };
      outcome =
        first?.kind === "intent" && first.intent === "humano"
          ? advance(prev, first, ctx)
          : first?.kind === "topic"
            ? advance(prev, first, { ...ctx, faq: await getFaq() })
            : plan && first?.kind === "option" // solo si lo dijo el intérprete con confianza alta: un «1» suelto sigue dando la bienvenida
              ? advance(prev, first, ctx)
              : welcomeOutcome(conv.channel);
      if (plan && "event" in plan) {
        const merged = plan.respuesta && first?.kind === "topic" && !outcome.handoff ? mergeTemaRespuesta(outcome.out, plan.respuesta) : null;
        if (merged) outcome = { ...outcome, out: merged };
        else outcome = withBridge(outcome, plan.bridge ?? plan.respuesta);
      }
    }
  } else if (isExpired(stored, now())) {
    ctxReset = true;
    // A medias hace más de 4 h: se descarta (sin datos del turno; el borrador no se toca) y se da la
    // bienvenida. El mensaje entrante no se procesa como respuesta.
    // Un pedido de persona escala igual (como en la sesión nueva).
    const g = text ? detectGlobalIntent(text) : null;
    if (g?.kind === "intent" && g.intent === "humano") {
      outcome = advance(freshSession(), g, { channel: conv.channel, siteBase });
    } else {
      const fresh = welcomeOutcome(conv.channel);
      outcome = { ...fresh, out: [{ body: COPY.sesionVencida }, ...fresh.out] };
    }
  } else if (pendingRes.kind === "confirmed") {
    // «Sí» a la candidata: avanza como si hubiera elegido esa opción (sin puente).
    const faq = pendingRes.optionId.startsWith(CONSULTA_PREFIX) || (prev.state === "asoc_estado" && pendingRes.optionId === "inactivo") ? await getFaq() : undefined;
    outcome = advance(prev, { kind: "option", optionId: pendingRes.optionId }, { channel: conv.channel, siteBase, faq });
  } else if (pendingRes.kind === "declined") {
    // «No, otra cosa»: se vuelve a mostrar el paso, sin sumar reintento.
    outcome = { session: prev, out: await renderCurrent(), effects: [] };
  } else if (numeroViejo) {
    // El número se mandó antes de que el bot mostrara la pregunta actual: respondía a la anterior. No avanza ni suma reintento.
    outcome = { session: prev, out: [{ body: COPY.numeroViejo }, ...(await renderCurrent())], effects: [] };
  } else if (opcionApurada) {
    // Número suelto a segundos del consentimiento: se confirma con botones antes de registrar la decisión.
    outcome = {
      session: { ...prev, pending: { optionId: opcionApurada.id, label: opcionApurada.label, state: prev.state, at: nowIso0 } },
      out: [confirmMessage(opcionApurada.label, COPY.confirmarApurado(soloNumero!, opcionApurada.label))],
      effects: [],
    };
  } else if (nudged && !optionId && text && AFIRMACIONES.has(normalize(text))) {
    // Respuesta al aviso de inactividad: se repite la pregunta sin avanzar ni tocar reintentos (Review Focus 2).
    // Sí persiste: limpia el aviso y renueva la espera.
    outcome = { session: prev, out: [{ body: COPY.seguimos }, ...(await renderCurrent())], effects: [] };
  } else if (!optionId && text && prev.state === "menu" && isPing(text)) {
    // «Hola» o «ahora sí?» con el menú ya mostrado: no es una opción inválida ni suma reintento. Si el menú se mostró
    // hace un instante («Hola» + «¿Cómo están?» seguidos) no se repite entero: alcanza con un aviso corto.
    const menuReciente = Number.isFinite(turnoMs) && Date.parse(nowIso0) - turnoMs < MENU_RECIENTE_MS;
    outcome = {
      session: prev,
      out: menuReciente ? [{ body: COPY.menuVisible }] : [{ ...nodeMessage("menu", conv.channel), body: COPY.menuDeNuevo }],
      effects: [],
    };
  } else if (
    !optionId && text && isDataStep(prev.state) && !(prev.state === "a_datos" && (tieneRotulos(text, asocStepsFor(conv.channel)) || text.split(/\r?\n/).filter((l) => l.trim()).length >= 3)) &&
    matchAyudaDato(text, prev.state) && !detectGlobalIntent(text)
  ) {
    // Duda sobre el dato que se pide («¿cuáles son los 13 caracteres?»): se explica y se repite lo pendiente, sin reintento.
    outcome = { session: prev, out: [{ body: COPY.asoc.ayuda[matchAyudaDato(text, prev.state)!] }, ...(await renderCurrent())], effects: [] };
  } else if (
    !optionId && text && isDataStep(prev.state) && !(prev.state === "a_datos" && (tieneRotulos(text, asocStepsFor(conv.channel)) || text.split(/\r?\n/).filter((l) => l.trim()).length >= 3)) &&
    matchQuestionTopic(text, prev.state) && !detectGlobalIntent(text)
  ) {
    // Pregunta del FAQ escrita donde se esperaba un dato («Quiero saber precios» en el nombre): se responde y se
    // repite la pregunta pendiente, sin guardarla como dato ni sumar reintento.
    const topic = matchQuestionTopic(text, prev.state)!;
    const answer = temaMessage(topic, siteBase, await getFaq());
    outcome = { session: prev, out: [{ body: answer.body }, ...(await renderCurrent())], effects: [] };
  } else if (
    !optionId && text && prev.state === "a_datos" && /[?¿]/.test(text) && !detectGlobalIntent(text) &&
    !tieneRotulos(text, asocStepsFor(conv.channel)) && text.split(/\r?\n/).filter((l) => l.trim()).length < 3
  ) {
    // Pregunta que no es un dato ni un tema del FAQ («¿tienen otro teléfono?»): se dice que no se resuelve acá, sin leerla como
    // dato ni sumar reintento, y se vuelve a pedir lo que falta.
    outcome = { session: prev, out: [{ body: COPY.asoc.sinRespuesta }, ...(await renderCurrent())], effects: [] };
  } else if (!optionId && !text) {
    // Audio, foto, documento, sticker...: se repite la pregunta sin avanzar ni sumar reintento (Review Focus 2).
    outcome = { session: prev, out: [{ body: COPY.soloTexto }, ...(await renderCurrent())], effects: [] };
    readOnly = true;
  } else {
    let event: BotEvent;
    let interpreted: BotOutcome | undefined; // respuesta ya resuelta por el intérprete (candidata, fuera de tema)
    if (optionId) {
      // Toque de botón/fila: sin NLU; `advance` valida el id contra el estado actual.
      event = { kind: "option", optionId };
    } else if (BUTTON_STATES.has(prev.state)) {
      // consulta_tema tras «¿Cómo me asocio?»: la persona ve cuatro opciones (la primera es «Quiero asociarme»).
      const current =
        prev.state === "consulta_tema" && prev.answers.tema === ASOCIARME_ID
            ? temaMessage(ASOCIARME_ID, siteBase, await getFaq())
            : nodeMessage(prev.state, conv.channel);
      // Primero los intents globales deterministas («persona», «menú»): no dependen del LLM.
      let options = toOptions(current);
      // consulta_tema: la lista de temas anterior sigue tocable, así que por etiqueta también vale. Los números
      // siguen atados a los botones visibles (1-3): los temas se suman después y solo matchean por etiqueta.
      if (prev.state === "consulta_tema" && !/^\s*\d{1,2}\s*$/.test(text!)) {
        const extra = toOptions(nodeMessage("consultas", conv.channel)).filter((o) => !options.some((b) => b.id === o.id));
        options = [...options, ...extra];
      }
      const global = detectGlobalIntent(text!);
      // Pregunta del FAQ escrita en un paso de botones (consentimiento, estado del REPROCANN...): por palabras clave, antes del
      // intérprete, que la daba por «fuera de tema» y derivaba a una persona («cuánto me va a salir»). Se responde y se repite el paso.
      // «datos» queda para el intérprete: en el consentimiento «dale, ¿qué hacen con mis datos?» mezcla aceptar y preguntar.
      const tema = !TOPIC_STATES.has(prev.state) ? matchQuestionTopic(text!, prev.state) : null;
      const preguntaFaq = tema === "datos" ? null : tema;
      // «¿Hay cannabis a la venta?»: no hay nada a la venta. Respuesta fija, sin depender del modelo, en cualquier paso de botones.
      const sinVenta = !global && matchTopic(text!) === "no_venta" && classifyDeterministic(text!, options) === null;
      if (global) {
        event = global;
      } else if (sinVenta) {
        event = { kind: "topic", topic: "no_venta" };
      } else if (preguntaFaq && classifyDeterministic(text!, options) === null) {
        event = { kind: "topic", topic: preguntaFaq };
      } else if (CONTEXT_STATES.has(prev.state) && (await interpOn())) {
        // Capa determinista primero (número/etiqueta); lo que no resuelve lo interpreta el modelo y, si no hay
        // resultado, queda el NLU de siempre (palabras clave de FAQ incluidas).
        const det = classifyDeterministic(text!, options);
        const plan = det ? null : await planFor(await interpret(options), options);
        if (plan && "outcome" in plan) {
          event = NO_ENTENDIDO; // no se usa: la respuesta ya está resuelta
          interpreted = plan.outcome;
        } else if (plan) {
          event = plan.event;
          bridge = plan.event.kind === "intent" ? undefined : plan.bridge;
          respuestaTema = plan.event.kind === "topic" ? plan.respuesta : undefined;
        } else {
          event = det ?? classifyOffline(text!, options);
        }
      } else {
        event = await classifyBounded(text!, options, tenantId, true);
      }
    } else {
      // Paso de texto libre: el texto es el dato. Solo si el validador lo rechaza (y no es un intent global) se
      // consulta al intérprete, con dígitos/correos enmascarados, sin historial y nunca en salud ni confirmaciones.
      const global = detectGlobalIntent(text!);
      event = global ?? { kind: "text", text: text! };
      // Lista de datos en texto libre (sin «Campo: valor»): el extractor la ordena; después pasa por los mismos validadores.
      if (!global && prev.state === "a_datos" && !/[?¿]/.test(text!) && !tieneRotulos(text!, asocStepsFor(conv.channel)) && (await interpOn())) {
        const pend = pasosPendientes(prev, conv.channel);
        const lineas = text!.split(/\r?\n/).filter((l) => l.trim()).length;
        // Un dato suelto («2kWK…») o tantas líneas como pendientes se leen por orden sin IA.
        if (pend.length > 1 && lineas !== pend.length && (text!.match(/\p{L}{2,}/gu)?.length ?? 0) >= 3) {
          const campos = await extraerDatos(text!, asocStepsFor(conv.channel), tenantId);
          if (campos) event = { kind: "text", text: aTextoConRotulos(campos) };
        }
      }
      const step = asocStep(prev.state);
      // Solo con al menos 2 palabras (texto enmascarado): un DNI/mail/teléfono mal tipeado conserva el error del validador.
      const palabras = maskSensitive(text!).match(/\p{L}{2,}/gu)?.length ?? 0;
      if (!global && step && !INTERPRETER_BLOCKED_STATES.has(prev.state) && !step.parse(text!).ok && palabras >= 2 && (await interpOn())) {
        const r = await interpret([], true);
        if (r?.kind === "tema" && r.topic) {
          // Pregunta del FAQ: respuesta fija + el mismo paso, sin reintento (como la rama de matchQuestionTopic).
          const answer = temaMessage(r.topic, siteBase, await getFaq());
          interpreted = { session: prev, out: [{ body: answer.body }, ...(await renderCurrent())], effects: [] };
        } else if (r?.kind === "humano") {
          event = { kind: "intent", intent: "humano" };
        } else if (r) {
          // Fuera de tema (u opción, que acá no existe): `advance` lleva los reintentos y la derivación; el puente
          // reemplaza el error genérico del validador salvo que haya derivado.
          const o = advance(prev, event, { channel: conv.channel, siteBase });
          // Sin puente válida se conserva el error específico del validador.
          interpreted = o.handoff || !r.puente ? o : { ...o, out: [{ body: r.puente }, ...o.out.slice(1)] };
        }
      }
    }


    // Respuestas por ONG (precios, médicos): solo se leen cuando el paciente elige un tema del FAQ.
    const faq =
      event.kind === "topic" ||
      (event.kind === "option" && (event.optionId.startsWith(CONSULTA_PREFIX) || (prev.state === "asoc_estado" && event.optionId === "inactivo")))
        ? await getFaq()
        : undefined;

    // Pregunta del FAQ en un paso de botones (consentimiento, estado del REPROCANN, resumen...): se responde y se
    // repite el paso, sin sumar reintento (antes el segundo intento derivaba a una persona).
    const askedInStep = event.kind === "topic" && !TOPIC_STATES.has(prev.state);

    outcome = interpreted ?? (askedInStep
      ? {
          session: prev,
          // Con respuesta conversacional, ella reemplaza el texto fijo del tema (conserva su línea de enlace); el paso actual sigue igual.
          out: [
            { body: (() => { const fixed = temaMessage((event as { topic: string }).topic, siteBase, faq).body; return respuestaTema ? respuestaConEnlace(fixed, respuestaTema) : fixed; })() },
            ...(await renderCurrent()),
          ],
          effects: [],
        }
      : advance(prev, event, { channel: conv.channel, siteBase, faq }));

    if (respuestaTema && !askedInStep && !interpreted && event.kind === "topic" && !outcome.handoff) {
      // Tema conversacional: un solo mensaje (respuesta + los mismos botones/enlace). Si la forma no lo permite, queda la respuesta como puente.
      const merged = mergeTemaRespuesta(outcome.out, respuestaTema);
      if (merged) outcome = { ...outcome, out: merged };
      else bridge = respuestaTema;
    }
    if (bridge) outcome = withBridge(outcome, bridge);
  }

  // Ya dijo que tiene el REPROCANN activo («Quiero asociarme, tengo repro vigente»): no se le vuelve a preguntar; sigue el consentimiento.
  // Dos caminos: pedido explícito de alta desde el menú/inicio, o cuando el turno ya cayó en la pregunta de estado.
  if (text && !optionId && !outcome.handoff && !mensajeLargo && declaraReprocannActivo(text)) {
    const ctxA = { channel: conv.channel, siteBase };
    const desdeMenu = !stored || ["menu", "consultas", "consulta_tema"].includes(prev.state);
    let enEstado: BotOutcome | null = null;
    let previos: OutMessage[] = [];
    let efectosPrevios: BotOutcome["effects"] = [];
    if (outcome.session.state === "asoc_estado" && prev.state !== "asoc_estado") {
      enEstado = outcome;
      previos = outcome.out.slice(0, -1); // la última es la pregunta de estado
      efectosPrevios = outcome.effects;
    } else if (desdeMenu && (quiereAsociarse(text) || preguntaDispensa(text))) {
      const s1 = advance({ ...prev, state: "menu" }, { kind: "option", optionId: "asociarme" }, ctxA);
      if (s1.session.state === "asoc_estado") {
        enEstado = s1;
        efectosPrevios = s1.effects;
      }
    }
    if (enEstado) {
      const s2 = advance(enEstado.session, { kind: "option", optionId: "activo" }, ctxA);
      if (!s2.handoff && s2.session.state !== "asoc_estado") {
        // Si en el mismo mensaje preguntó algo («¿de dónde son?»), se responde primero: no se pierde detrás del avance.
        const q = matchQuestionTopic(text);
        const respuestaQ: OutMessage[] = q ? [{ body: temaMessage(q, siteBase, await getFaq()).body }] : [];
        outcome = { ...s2, out: [...respuestaQ, ...previos, { body: COPY.estadoYaDicho }, ...s2.out], effects: [...efectosPrevios, ...s2.effects] };
      }
    }
  }

  // Sesión nueva (o chat cerrado por el equipo) de alguien con un trámite ya en curso o que ya es socio: antes del menú se le avisa,
  // en vez de recibir la bienvenida de cero como si no hubiera hecho nada. Solo informa; el turno sigue igual.
  if (!stored && text && conv.lead_id && !outcome.handoff) {
    try {
      const { data: lead } = await db.from("leads").select("status").eq("id", conv.lead_id).maybeSingle();
      const status = (lead as { status: string } | null)?.status;
      const aviso = status === "socio" ? COPY.yaEsSocio : status === "handoff" || status === "en_seguimiento" ? COPY.tramiteEnCurso : null;
      if (aviso) outcome = { ...outcome, out: [{ body: aviso }, ...outcome.out] };
    } catch {
      /* el aviso es un extra: nunca corta el turno */
    }
  }

  // ------------------------------------------------------------------ efectos previos al envío
  const out: OutMessage[] = [...outcome.out];
  // La pregunta que venía mezclada con los datos se responde primero; después, lo de siempre (anotado / qué falta / resumen).
  if (preguntaMixta) out.unshift({ body: temaMessage(preguntaMixta, siteBase, await getFaq()).body });
  // Dos preguntas en un mismo mensaje («cómo asociarme y cuánto costaba»): además del tema respondido, se contesta el otro primero
  // (el del último mensaje conserva los botones). Máximo uno extra, y solo si el turno respondió un tema del FAQ.
  const respondido = outcome.session.answers.ult;
  if (text && respondido && !preguntaMixta && !outcome.handoff && outcome.session.state === "consulta_tema" && out.length > 0) {
    const otro = matchTopics(text).find((t) => t !== respondido && t !== "datos" && t !== "web");
    if (otro) out.unshift({ body: temaMessage(otro, siteBase, await getFaq()).body });
  }
  // «No me deja cambiar el lugar de cultivo»: antes de pasar con una persona, la guía que explica cómo se hace en el REPROCANN.
  if (text && outcome.handoff && dificultadCultivo(text)) out.unshift(guideMessage("domicilio-cultivo", siteBase));
  if (deps.adjuntoAck && text && out.length) out.push({ body: COPY.adjuntoRecibido });
  let session = outcome.session;
  let handoff = !!outcome.handoff;
  let leadUpdate: { status?: LeadStatus } = { ...outcome.leadUpdate };
  const consentEffect = outcome.effects.find((e) => e.type === "consent");

  /**
   * El borrador debe pasar el mismo esquema que la página de firma (puede haberse vencido y limpiado,
   * o traer un dato que la web rechaza). Si no, se reinicia la carga desde el nombre.
   */
  const validDraft = async () => {
    const draft = await readDraft(db, conv.id);
    return draftToAsociacionDatos(draft) ? draft : null;
  };
  const restartAsoc = async () => {
    if (conv.channel === "whatsapp") await saveDraftField(db, conv.id, "telefono", conv.external_id);
    const answers = { ...session.answers };
    delete answers.faltan;
    session = { ...session, state: "a_datos", retries: 0, answers };
    out.push({ body: `${COPY.asoc.reiniciar}\n\n${COPY.asoc.datos.faltan}${plantilla(asocStepsFor(conv.channel))}` });
  };

  for (const effect of outcome.effects) {
    if (effect.type === "check_applicant") {
      // Ya es socio o tiene un trámite abierto: se informa y se vuelve a la bienvenida (sin lead, derivación ni borrador).
      if (conv.channel !== "whatsapp") continue;
      const found = await findApplicantByPhone(db, conv.external_id);
      if (found) {
        const fresh = welcomeOutcome(conv.channel);
        session = fresh.session;
        out.splice(0, out.length, { body: COPY.solicitante[found.kind](found.nombre) }, ...fresh.out);
      }
    } else if (effect.type === "draft") {
      await saveDraftField(db, conv.id, effect.field, effect.value);
    } else if (effect.type === "consent") {
      // F5: en WhatsApp el teléfono de la asociación sale del wa_id (idempotente).
      if (effect.kind === "datos_personales_salud" && conv.channel === "whatsapp") {
        await saveDraftField(db, conv.id, "telefono", conv.external_id);
      }
    } else if (effect.type === "draft_summary") {
      const draft = await validDraft();
      const existing = draft ? await findExistingApplicant(db, draft.dni) : null;
      if (!draft) {
        await restartAsoc();
      } else if (existing) {
        const h = toHandoff(session);
        session = h.session;
        handoff = true;
        leadUpdate = { ...leadUpdate, ...h.leadUpdate };
        out.push({ body: COPY.asoc.existente[existing] }, ...h.out);
      } else {
        out.push(buildResumen(draft, conv.channel));
      }
    } else if (effect.type === "signing_link") {
      if (!(await validDraft())) {
        await restartAsoc();
        continue;
      }
      // Sin base de la ONG no se crea el token ni se manda un enlace (falla cerrado).
      const r = siteBase ? await createSigningToken(db, conv.id, now()) : null;
      if (siteBase && r?.ok) {
        out.push({ body: COPY.asoc.linkFirma, link: { label: COPY.asoc.linkLabel, url: `${signingPath(siteBase)}${r.token}` } });
      } else {
        if (!siteBase) console.error("[bot] sin base pública de la ONG: no se manda el enlace de firma");
        // Sin link: desde el resumen se vuelve al resumen (Confirmar de nuevo); desde a_firma queda en
        // a_firma (botón «Nuevo enlace»).
        session = { ...session, state: prev.state === "a_firma" ? "a_firma" : "a_resumen", retries: 0 };
        out.push({ body: siteBase ? COPY.asoc.demasiadosLinks : COPY.asoc.sinEnlace });
      }
    }
  }

  if (handoff) {
    leadUpdate = { ...leadUpdate, status: "handoff" };
    // Fuera de horario: el lead queda en cola (status handoff) y el aviso lo aclara.
    const hours = await loadBusinessHours(db);
    let closed = false;
    try {
      closed = !!hours && !isWithinBusinessHours(now(), hours);
    } catch {
      closed = false; // un error de horario nunca corta el handoff
    }
    // «Otra consulta → Con el equipo» ya pide dejar la consulta por escrito y no habla de horarios: se respeta tal cual.
    if (hours && closed && out.at(-1)?.body !== COPY.consultas.derivada) {
      // La respuesta de handoff es siempre la última acumulada: se reemplaza por el aviso de horario.
      const msg: OutMessage = { body: outOfHoursReply(hours) };
      if (out.length) out[out.length - 1] = msg;
      else out.push(msg);
    }
  }

  // Nombre y datos de ESTA ONG en los textos ({{ong.*}}): se completa al final, una sola vez, con lo que sale al paciente.
  const ong = await getOngTextVars(tenantId);
  for (let i = 0; i < out.length; i++) out[i] = fillOutMessage(out[i], ong);

  // Doble toque o ráfaga («Lo tengo activo» dos veces, «Quiero asociarme» + «Consultas» juntos): no se repite un mensaje idéntico a uno
  // que ya salió hace segundos. El aviso de «solo texto» se frena más (varios adjuntos seguidos reciben un solo aviso).
  if (out.length) {
    const nowMs = now().getTime();
    const recientes = await recentOutTexts(db, conv.id, new Date(nowMs - SOLO_TEXTO_FRENO_MS).toISOString());
    if (recientes.length) {
      const esAviso = (t: string) => t.startsWith(COPY.soloTexto.slice(0, 30));
      if (out.some((m) => esAviso(inboxText(m, siteBase)) && recientes.some((r) => esAviso(r.text)))) {
        out.length = 0; // adjunto repetido: ya se avisó
      } else {
        const keep = out.filter((m) => {
          const t = inboxText(m, siteBase);
          return !recientes.some((r) => r.text === t && nowMs - r.at <= REPETIDO_MS);
        });
        out.splice(0, out.length, ...keep);
      }
    }
  }

  // ------------------------------------------------------------------ envío (antes de persistir)
  // Si Meta rechaza un mensaje, el paciente no lo vio y el estado no debe avanzar (si no, los
  // reintentos acumulados lo derivan a humano sin haber visto nada).
  const sent: { m: OutMessage; messageId: string | null }[] = [];
  let failed = false;
  let limitReached = false;
  const outsideWindow =
    conv.channel === "whatsapp" &&
    now().getTime() - (conv.last_inbound_at ? new Date(conv.last_inbound_at).getTime() : 0) > WINDOW_MS; // texto libre no permitido
  if (outsideWindow) {
    failed = out.length > 0;
  } else {
    for (const m of out) {
      try {
        const res = await sendMessageForTenant(tenantId, conv.channel, conv.external_id, m);
        if (!res.ok) {
          console.error("[bot] sendMessage falló", res.error);
          failed = true;
          if (res.error === "limit_reached") limitReached = true;
        } else {
          sent.push({ m, messageId: res.messageId ?? null });
        }
      } catch (e) {
        console.error("[bot] sendMessage falló", e instanceof Error ? e.message : String(e));
        failed = true;
      }
      if (failed) break; // en orden: no se manda el mensaje interactivo sin el aviso previo
    }
  }

  const recordSent = async () => {
    for (const { m, messageId } of sent) {
      await recordOutbound(tenantId, { conversationId: conv.id, text: inboxText(m, siteBase), messageExternalId: messageId });
    }
  };

  // Tope mensual de mensajes: se deriva a una persona (sin reintentos ni bucle) y no se avanza el estado.
  if (limitReached) {
    await recordSent();
    const { error: lerr } = await db.from("conversations").update({ handled_by: "human", bot_active: false }).eq("id", conv.id);
    if (lerr) throw new Error(`runBot: conversations update: ${lerr.message}`);
    return;
  }

  // Envío fallido: no se avanza el estado. Salvo la derivación a humano, que se guarda igual para que
  // el equipo vea el lead en la bandeja, y una reserva ya hecha (`committed`), que pasa a `fin`.
  // Un mensaje sin texto nunca persiste estado.
  if (readOnly || (failed && !handoff && !outcome.committed)) {
    await recordSent();
    return;
  }

  // ------------------------------------------------------------------ persistencia
  const delivered = !failed;
  const withConsent = !!consentEffect && delivered;
  const needsLead = Object.keys(leadUpdate).length > 0;
  let { contact_id: contactId, lead_id: leadId } = conv;
  const nowIso = now().toISOString();
  // Frontera de privacidad del historial: se marca ctxSince al entrar a un estado de contexto desde un paso de datos
  // (o sesión nueva/reiniciada) y no se guarda fuera de ellos; así el intérprete nunca lee lo tipeado en datos.
  const finalSession: BotSession = { ...session };
  if (!CONTEXT_STATES.has(session.state)) delete finalSession.ctxSince;
  else if (!stored || ctxReset || !CONTEXT_STATES.has(prev.state)) finalSession.ctxSince = nowIso;
  else if (!finalSession.ctxSince && prev.ctxSince) finalSession.ctxSince = prev.ctxSince;
  const convPatch: TablesUpdate<"conversations"> = {
    bot_state: JSON.stringify(toStored(finalSession, nowIso)),
    bot_active: !handoff,
    // Espera de respuesta (para el aviso de inactividad); toda persistencia limpia el aviso enviado.
    bot_waiting_since: !handoff && esperaRespuesta(session.state) ? nowIso : null,
    bot_nudged_at: null,
  };

  if ((withConsent || needsLead) && !contactId) {
    const c = await resolveContactId(db, {
      email: null,
      phone: conv.channel === "whatsapp" ? conv.external_id : null,
      display: conv.contact_name ?? "Contacto",
    });
    if (c.error || !c.contactId) throw new Error(`runBot: contacto: ${c.error ?? "sin data"}`);
    contactId = c.contactId;
    convPatch.contact_id = contactId;
  }
  // El bot solo crea el lead de handoff: el de asociación nace al firmar (web) y el de turno al reservar.
  if (needsLead && !leadId) {
    const { data: l, error: le } = await db
      .from("leads")
      .insert({ contact_id: contactId, channel_source: CHANNEL_SOURCE[conv.channel] })
      .select("id")
      .single();
    if (le || !l) throw new Error(`runBot: leads insert: ${le?.message ?? "sin data"}`);
    leadId = (l as { id: string }).id;
    convPatch.lead_id = leadId;
  }
  // Turno reservado: se vincula la conversación (solo campos vacíos, nunca se pisa lo existente).
  // Solo WhatsApp: el teléfono es el wa_id verificado; en Instagram/Messenger la identidad no se verifica.
  if (outcome.booked && conv.channel === "whatsapp") {
    if (!contactId && outcome.booked.contactId) {
      contactId = outcome.booked.contactId;
      convPatch.contact_id = contactId;
    }
    if (!leadId && outcome.booked.leadId) {
      leadId = outcome.booked.leadId;
      convPatch.lead_id = leadId;
    }
  }
  if (handoff) convPatch.handled_by = "human";

  // Orden: primero evidencia (consents) y lead; recién después el estado de la conversación, así un
  // fallo no deja bot_state avanzado ni consent marcado.
  if (leadId && needsLead) {
    const { error: lue } = await db.from("leads").update(leadUpdate).eq("id", leadId);
    if (lue) throw new Error(`runBot: leads update: ${lue.message}`);
  }

  if (withConsent && consentEffect?.type === "consent" && contactId) {
    const { error: cerr } = await db
      .from("consents")
      .insert({ contact_id: contactId, kind: consentEffect.kind, text_version: CONSENT_TEXT_VERSION });
    if (cerr) throw new Error(`runBot: consents insert: ${cerr.message}`);
  }

  // Sin consentimiento registrado, la sesión no lo marca.
  if (consentEffect && !withConsent) convPatch.bot_state = JSON.stringify(toStored({ ...finalSession, consent: prev.consent }, nowIso));

  const { error: upErr } = await db.from("conversations").update(convPatch).eq("id", conv.id);
  if (upErr) throw new Error(`runBot: conversations update: ${upErr.message}`);

  // Aviso push de la derivación (el bot no corre si ya lo tiene una persona).
  if (handoff) {
    await notifyPush(tenantId, "derivacion", {
      title: "Chat derivado al equipo",
      body: `${conv.contact_name || "Un contacto"} necesita que lo atienda una persona.`,
      url: "/admin/leads",
      tag: `conv-${conv.id}`,
    });
  }

  await recordSent();
}

/** Resuelve la conversación (de la ONG indicada) por canal+external_id y corre el bot. */
export async function maybeRunBot(
  tenantId: string,
  channel: Channel,
  externalId: string,
  inboundText: string | null,
  optionId?: string | null,
  inboundMessageId?: string | null,
  // burstWaitMs 0: no espera (los mensajes de la ráfaga ya están guardados, p. ej. sondeo de Instagram) pero igual los junta.
  opts?: { burstWaitMs?: number; adjuntoAck?: boolean },
): Promise<void> {
  const receivedAt = new Date();
  const db = getTenantDb(tenantId);
  const { data } = await db
    .from("conversations")
    .select("id, bot_state")
    .eq("channel", channel)
    .eq("external_id", externalId)
    .maybeSingle();
  if (!data) return;
  const conv = data as { id: string; bot_state: string | null };
  let text = inboundText;
  // Ráfagas: solo texto libre, y solo sin sesión, en estados de contexto o en la lista de datos (un dato por mensaje, que se
  // juntan en líneas: si no, solo se leía el último y el resto se perdía). En los pasos de un solo dato cada mensaje es una respuesta.
  if (!optionId && inboundText?.trim() && inboundMessageId) {
    const state = parseSession(conv.bot_state)?.state;
    if (!state || CONTEXT_STATES.has(state) || state === "a_datos") {
      const r = await coalesceBurst(
        db,
        conv.id,
        inboundMessageId,
        inboundText,
        { ...(opts?.burstWaitMs === 0 ? { noWait: true } : opts?.burstWaitMs ? { waitMs: opts.burstWaitMs } : {}), ...(state === "a_datos" ? { sep: "\n" } : {}) },
      );
      if (r.action === "skip") return;
      text = r.text;
    }
  }
  await runBot(tenantId, conv.id, text, optionId, { receivedAt, ...(opts?.adjuntoAck ? { adjuntoAck: true } : {}) }, inboundMessageId ?? null);
}
