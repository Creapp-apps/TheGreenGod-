import { NODES } from "@/lib/publico/chat-script";
import { GUIAS, type Guide } from "@/lib/publico/guias";
import { COPY } from "./copy";
import { plantilla } from "./datos-lista";
import type { ResolvedFaq } from "./faq-config";
import type { AsocStepId, BotNode, BotOption, BotStateId, StaticStateId } from "./flow.types";
import { corregirMessage } from "./flows/asociacion";
import type { OutMessage, OutRow } from "./out-message";
import {
  parseCodigoVinculacion, parseDni, parseEmail, parseFechaNacimiento, parseNombreCompleto,
  parseTelefono, parseTexto, type Result,
} from "./validators";

/**
 * Árbol de conversación del bot como datos puros (spec 2026-12-01, botones).
 * - menu (bienvenida): asociarme -> asoc_estado; consultas (alias otra_consulta) -> consultas; guias -> guias.
 * - consultas: lista de temas `tema:<id>` -> consulta_tema; otra_consulta -> handoff; inicio -> menu.
 * - asoc_estado: activo -> consentimiento (flujo asociación); inactivo -> consentimiento (flujo turno).
 * - consentimiento: acepto -> a_nombre | t_medico (según flujo); no_acepto -> fin.
 * - guias: cada fila `guia:<slug>` responde con el resumen y el link; el estado queda en guias.
 * Los pasos a_* / t_* los implementan las Tareas 8 y 9.
 */

const DESC_MAX = 72;
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

const guide = (slug: Guide["slug"]): Guide => GUIAS.find((g) => g.slug === slug)!;

export const GUIDE_ROWS: { slug: Guide["slug"]; title: string; description: string }[] = (
  ["mi-argentina", "reprocann", "ley-27350", "codigo-vinculacion", "domicilio-cultivo"] as const
).map((slug) => ({ slug, title: COPY.guias.rows[slug], description: clip(guide(slug).short, DESC_MAX) }));

export const GUIDE_PREFIX = "guia:";

export const CONSULTA_PREFIX = "tema:";
export const OTRA_CONSULTA = "otra_consulta";
export const MAS_TEMAS = "mas_temas";
export const INICIO = "inicio";
/** Opción «Quiero asociarme»: mismo id en el menú y tras la respuesta de «¿Cómo me asocio?». */
export const ASOCIARME_ID = "asociarme";
/** Alias del botón de bienvenida viejo (mensajes ya enviados antes del cambio). */
export const CONSULTAS_BTN = "consultas";

/** Temas del chat web que responde el bot (todos menos `persona`); si falta el nodo se omite. */
export const CONSULTA_TEMAS = Object.keys(COPY.consultas.temas) as (keyof typeof COPY.consultas.temas)[];

const consultaNode = (id: string) => NODES.find((n) => n.id === id);

const CONSULTAS_ROWS = (): OutRow[] => [
  ...CONSULTA_TEMAS.filter((t) => consultaNode(t)).map((t) => ({
    id: `${CONSULTA_PREFIX}${t}`,
    title: COPY.consultas.temas[t],
  })),
  { id: OTRA_CONSULTA, title: COPY.consultas.otra },
  { id: INICIO, title: COPY.consultas.inicio },
];

const CONSULTA_BUTTONS: OutMessage["buttons"] = [
  { id: MAS_TEMAS, title: COPY.consultas.masTemas },
  { id: OTRA_CONSULTA, title: COPY.consultas.otra },
  { id: INICIO, title: COPY.consultas.inicio },
];

/** Respuesta de un tema: texto del chat web (fuente única) + línea con el enlace si el nodo tiene acción. */
export function temaMessage(temaId: string, siteBase: string | null = null, faq: ResolvedFaq = {}): OutMessage {
  const n = consultaNode(temaId);
  if (!n) return BOT_FLOW.consulta_tema.message;
  // Lo cargado por la ONG (precios, cuota y dispensa) pisa el texto genérico del chat web.
  const answer = (faq[temaId as "costo" | "cuota"] ?? n.answer).join("\n\n");
  // Se recorta solo la respuesta: la línea del enlace nunca se corta.
  // Sin base de la ONG no hay enlace (falla cerrado): nunca la URL de otra ONG.
  const link = n.action && siteBase ? `\n\n${n.action.label}: ${siteBase}${n.action.href}` : "";
  const body = clip(answer, 1024 - link.length) + link;
  // «¿Cómo me asocio?» trae el enlace a la web: además se ofrece asociarse acá mismo (cuatro opciones: va en lista).
  if (temaId === ASOCIARME_ID) {
    return {
      body,
      list: {
        cta: COPY.consultas.ctaOpciones,
        rows: [
          { id: ASOCIARME_ID, title: COPY.welcome.asociarme },
          { id: MAS_TEMAS, title: COPY.consultas.masTemas },
          { id: OTRA_CONSULTA, title: COPY.consultas.otra },
          { id: INICIO, title: COPY.consultas.inicio },
        ],
      },
    };
  }
  return { body, buttons: CONSULTA_BUTTONS };
}

export const BOT_FLOW: Record<StaticStateId, BotNode> = {
  menu: {
    id: "menu",
    message: {
      body: COPY.welcome.body,
      buttons: [
        { id: "asociarme", title: COPY.welcome.asociarme },
        { id: CONSULTAS_BTN, title: COPY.welcome.consultas },
        { id: "guias", title: COPY.welcome.guias },
      ],
    },
  },
  asoc_estado: {
    id: "asoc_estado",
    message: {
      body: COPY.asocEstado.body,
      buttons: [
        { id: "activo", title: COPY.asocEstado.activo },
        { id: "inactivo", title: COPY.asocEstado.inactivo },
      ],
    },
  },
  consentimiento: {
    id: "consentimiento",
    message: {
      body: COPY.consentimiento.body,
      buttons: [
        { id: "acepto", title: COPY.consentimiento.acepto },
        { id: "no_acepto", title: COPY.consentimiento.noAcepto },
      ],
    },
  },
  guias: {
    id: "guias",
    message: {
      body: COPY.guias.body,
      list: {
        cta: COPY.guias.cta,
        rows: GUIDE_ROWS.map((r) => ({ id: `${GUIDE_PREFIX}${r.slug}`, title: r.title, description: r.description })),
      },
    },
  },
  consultas: {
    id: "consultas",
    message: { body: COPY.consultas.body, list: { cta: COPY.consultas.cta, rows: CONSULTAS_ROWS() } },
  },
  consulta_tema: {
    id: "consulta_tema",
    message: { body: COPY.consultas.temaGenerico, buttons: CONSULTA_BUTTONS },
  },
  otra_consulta: {
    id: "otra_consulta",
    message: {
      body: COPY.consultas.otraPregunta,
      buttons: [
        { id: "otra_temario", title: COPY.consultas.otraTemario },
        { id: "otra_equipo", title: COPY.consultas.otraEquipo },
        { id: INICIO, title: COPY.consultas.inicio },
      ],
    },
  },
  ofrecer_humano: {
    id: "ofrecer_humano",
    message: {
      body: COPY.ofrecerHumano.atascado,
      buttons: [
        { id: "humano_si", title: COPY.ofrecerHumano.si },
        { id: "humano_no", title: COPY.ofrecerHumano.no },
      ],
    },
  },
  handoff: { id: "handoff", message: { body: COPY.handoffNode } },
  fin: { id: "fin", message: { body: COPY.fin } },
};

export const STATIC_STATES = Object.keys(BOT_FLOW) as StaticStateId[];

export function isStaticState(id: BotStateId): id is StaticStateId {
  return Object.hasOwn(BOT_FLOW, id);
}

export type AsocTextStepId = Exclude<AsocStepId, "a_resumen" | "a_firma">;
export type AsocStep = {
  state: AsocTextStepId;
  /** Campo principal del borrador (el nacimiento guarda además `edad`). */
  field: string;
  prompt: string;
  /** campo -> valor; un `Effect draft` por entrada, en orden. */
  parse: (s: string) => Result<Record<string, string>>;
};

const single = (field: string, r: Result<string>): Result<Record<string, string>> =>
  r.ok ? { ok: true, value: { [field]: r.value } } : r;

const P = COPY.asoc.prompts;

/** Pasos de texto de la asociación, en orden. `a_telefono` solo fuera de WhatsApp (ver `asocStepsFor`). */
export const ASOC_STEPS: AsocStep[] = [
  {
    state: "a_nombre",
    field: "nombre",
    prompt: P.a_nombre,
    // Un solo texto con el nombre completo; se guarda en dos campos del borrador (nombre, apellido).
    parse: (s) => {
      const r = parseNombreCompleto(s);
      return r.ok ? { ok: true, value: { nombre: r.value.nombre, apellido: r.value.apellido } } : r;
    },
  },
  {
    state: "a_nacimiento",
    field: "fecha_nacimiento",
    prompt: P.a_nacimiento,
    parse: (s) => {
      const r = parseFechaNacimiento(s);
      return r.ok ? { ok: true, value: { fecha_nacimiento: r.value.iso, edad: String(r.value.edad) } } : r;
    },
  },
  { state: "a_dni", field: "dni", prompt: P.a_dni, parse: (s) => single("dni", parseDni(s)) },
  { state: "a_email", field: "email", prompt: P.a_email, parse: (s) => single("email", parseEmail(s)) },
  { state: "a_telefono", field: "telefono", prompt: P.a_telefono, parse: (s) => single("telefono", parseTelefono(s)) },
  { state: "a_codigo", field: "codigo_vinculacion", prompt: P.a_codigo, parse: (s) => single("codigo_vinculacion", parseCodigoVinculacion(s)) },
  { state: "a_domicilio", field: "domicilio", prompt: P.a_domicilio, parse: (s) => single("domicilio", parseTexto(s, 160, "domicilio")) },
  { state: "a_localidad", field: "localidad", prompt: P.a_localidad, parse: (s) => single("localidad", parseTexto(s, 80, "localidad")) },
  { state: "a_provincia", field: "provincia", prompt: P.a_provincia, parse: (s) => single("provincia", parseTexto(s, 80, "provincia")) },
  { state: "a_medico", field: "medico_tratante", prompt: P.a_medico, parse: (s) => single("medico_tratante", parseTexto(s, 120, "médico/a tratante")) },
  { state: "a_matricula", field: "medico_matricula", prompt: P.a_matricula, parse: (s) => single("medico_matricula", parseTexto(s, 40, "matrícula")) },
  { state: "a_diagnostico", field: "diagnostico", prompt: P.a_diagnostico, parse: (s) => single("diagnostico", parseTexto(s, 600, "diagnóstico")) },
];

export const asocStep = (id: BotStateId): AsocStep | undefined => ASOC_STEPS.find((st) => st.state === id);

/**
 * Datos que carga el EQUIPO y no se le piden a la persona: el profesional tratante y su matrícula se asignan al revisar
 * el trámite, según los profesionales cargados en la ONG. Siguen siendo pasos válidos (se editan desde la bandeja).
 */
const SOLO_EQUIPO: ReadonlySet<string> = new Set(["a_medico", "a_matricula"]);

/** Pasos que se le piden a la persona en el canal: en WhatsApp el teléfono sale del wa_id; el médico y la matrícula los carga el equipo. */
export const asocStepsFor = (channel: string): AsocStep[] =>
  ASOC_STEPS.filter((st) => !SOLO_EQUIPO.has(st.state) && (st.state !== "a_telefono" || channel !== "whatsapp"));

/** Todos los datos del trámite en el canal, incluidos los que completa el equipo (para la bandeja y la ficha). */
export const asocStepsAdmin = (channel: string): AsocStep[] =>
  ASOC_STEPS.filter((st) => st.state !== "a_telefono" || channel !== "whatsapp");

const RESUMEN_NODE: OutMessage = {
  body: COPY.asoc.resumen.generico,
  buttons: [
    { id: "confirmar", title: COPY.asoc.resumen.confirmar },
    { id: "corregir", title: COPY.asoc.resumen.corregir },
  ],
};

/** Link ya enviado: se ofrece pedir uno nuevo (vencido, perdido). */
export const NUEVO_ENLACE = "nuevo_enlace";
const FIRMA_NODE: OutMessage = {
  body: COPY.asoc.firma,
  buttons: [{ id: NUEVO_ENLACE, title: COPY.asoc.nuevoEnlace }],
};

/**
 * Mensaje del estado. a_resumen real lo arma el runner con `buildResumen` (datos del borrador);
 * acá queda una versión genérica con los mismos botones. Los t_* sin handler caen al menú.
 */
export function nodeMessage(id: BotStateId, channel: string): OutMessage {
  if (isStaticState(id)) return BOT_FLOW[id].message;
  if (id === "a_datos") return { body: COPY.asoc.datos.intro + plantilla(asocStepsFor(channel)) + COPY.asoc.datos.pie };
  const step = asocStep(id);
  if (step) return { body: step.prompt };
  if (id === "a_resumen") return RESUMEN_NODE;
  if (id === "a_corregir") return corregirMessage(channel);
  if (id === "a_firma") return FIRMA_NODE;
  return BOT_FLOW.menu.message;
}

/** Opciones del estado para el NLU de texto libre (id + título). */
export function nodeOptions(id: BotStateId, channel: string): BotOption[] {
  const m = nodeMessage(id, channel);
  return (m.buttons ?? m.list?.rows ?? []).map((o) => ({ id: o.id, label: o.title }));
}

/** Resumen de una guía con el link a la web. */
export function guideMessage(slug: Guide["slug"], siteBase: string | null = null): OutMessage {
  const g = guide(slug);
  return {
    body: `📖 *${g.title}*\n\n${g.short}\n\n${COPY.guias.footer}`,
    ...(siteBase ? { link: { label: COPY.guias.leer, url: `${siteBase}/guias/${slug}` } } : {}),
  };
}
