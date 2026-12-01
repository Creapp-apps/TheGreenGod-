import { SITE_URL } from "@/lib/meta/config";
import { GUIAS, type Guide } from "@/lib/publico/guias";
import { COPY } from "./copy";
import type { AsocStepId, BotNode, BotOption, BotStateId, StaticStateId } from "./flow.types";
import { corregirMessage } from "./flows/asociacion";
import type { OutMessage } from "./out-message";
import {
  parseCodigoVinculacion, parseDni, parseEmail, parseFechaNacimiento, parseNombreCompleto,
  parseNumeroTramite, parseTelefono, parseTexto, type Result,
} from "./validators";

/**
 * Árbol de conversación del bot como datos puros (spec 2026-12-01, botones).
 * - menu (bienvenida): asociarme -> asoc_estado; otra_consulta -> handoff; guias -> guias.
 * - asoc_estado: activo -> consentimiento (flujo asociación); inactivo -> consentimiento (flujo turno).
 * - consentimiento: acepto -> a_nombre | t_medico (según flujo); no_acepto -> fin.
 * - guias: cada fila `guia:<slug>` responde con el resumen y el link; el estado queda en guias.
 * Los pasos a_* / t_* los implementan las Tareas 8 y 9.
 */

const DESC_MAX = 72;
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

const guide = (slug: Guide["slug"]): Guide => GUIAS.find((g) => g.slug === slug)!;

export const GUIDE_ROWS: { slug: Guide["slug"]; title: string; description: string }[] = (
  ["mi-argentina", "reprocann", "ley-27350"] as const
).map((slug) => ({ slug, title: COPY.guias.rows[slug], description: clip(guide(slug).short, DESC_MAX) }));

export const GUIDE_PREFIX = "guia:";

export const BOT_FLOW: Record<StaticStateId, BotNode> = {
  menu: {
    id: "menu",
    message: {
      body: COPY.welcome.body,
      buttons: [
        { id: "asociarme", title: COPY.welcome.asociarme },
        { id: "otra_consulta", title: COPY.welcome.consultas },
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
  { state: "a_tramite", field: "numero_tramite", prompt: P.a_tramite, parse: (s) => single("numero_tramite", parseNumeroTramite(s)) },
  { state: "a_domicilio", field: "domicilio", prompt: P.a_domicilio, parse: (s) => single("domicilio", parseTexto(s, 160, "domicilio")) },
  { state: "a_localidad", field: "localidad", prompt: P.a_localidad, parse: (s) => single("localidad", parseTexto(s, 80, "localidad")) },
  { state: "a_provincia", field: "provincia", prompt: P.a_provincia, parse: (s) => single("provincia", parseTexto(s, 80, "provincia")) },
  { state: "a_medico", field: "medico_tratante", prompt: P.a_medico, parse: (s) => single("medico_tratante", parseTexto(s, 120, "médico/a tratante")) },
  { state: "a_matricula", field: "medico_matricula", prompt: P.a_matricula, parse: (s) => single("medico_matricula", parseTexto(s, 40, "matrícula")) },
  { state: "a_diagnostico", field: "diagnostico", prompt: P.a_diagnostico, parse: (s) => single("diagnostico", parseTexto(s, 600, "diagnóstico")) },
];

export const asocStep = (id: BotStateId): AsocStep | undefined => ASOC_STEPS.find((st) => st.state === id);

/** Pasos que aplican al canal: en WhatsApp el teléfono sale del wa_id y no se pregunta. */
export const asocStepsFor = (channel: string): AsocStep[] =>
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
export function guideMessage(slug: Guide["slug"]): OutMessage {
  const g = guide(slug);
  return {
    body: `📖 *${g.title}*\n\n${g.short}\n\n${COPY.guias.footer}`,
    link: { label: COPY.guias.leer, url: `${SITE_URL}/guias/${slug}` },
  };
}
