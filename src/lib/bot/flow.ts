import { SITE_URL } from "@/lib/meta/config";
import { GUIAS, type Guide } from "@/lib/publico/guias";
import { COPY } from "./copy";
import type { BotNode, BotOption, BotStateId, StaticStateId } from "./flow.types";
import type { OutMessage } from "./out-message";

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

/** Mensaje del estado. Los pasos a_* / t_* aún sin handler caen al menú. */
export function nodeMessage(id: BotStateId): OutMessage {
  return (isStaticState(id) ? BOT_FLOW[id] : BOT_FLOW.menu).message;
}

/** Opciones del estado para el NLU de texto libre (id + título). */
export function nodeOptions(id: BotStateId): BotOption[] {
  const m = nodeMessage(id);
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
