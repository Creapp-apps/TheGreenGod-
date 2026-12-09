import type { OngTextVars } from "@/lib/brand/ong-fill";
import { COPY } from "./copy";
import type { ResolvedFaq } from "./faq-config";
import { temaMessage } from "./flow";
import { TOPIC_IDS } from "./interpreter";
import { fillOutMessage, renderPlainText } from "./out-message";

/** Las comillas triples cerrarían el bloque de datos del prompt. */
const noTriple = (t: string) => t.replace(/"""/g, '"');

/** Tope de la base que se manda al modelo (caracteres). */
export const BASE_MAX_CHARS = 8500;

/**
 * Base de conocimiento del modo conversacional: SOLO textos aprobados de la ONG, en texto plano y rotulados por
 * tema (respuestas fijas del FAQ, con lo que la ONG cargó en Ajustes) más una descripción corta del alta.
 * Después van las respuestas propias de la ONG como `[propia:<título>]`. Sin enlaces (siteBase null), sin datos de personas. Los bloques que no entran en el tope se omiten enteros.
 */
export function buildKnowledgeBase(faq: ResolvedFaq, ong: OngTextVars): string {
  const blocks: string[] = [];
  for (const id of TOPIC_IDS) {
    const m = fillOutMessage(temaMessage(id, null, faq), ong);
    blocks.push(`[tema:${id}]\n${renderPlainText({ body: m.body })}`);
  }
  const alta = [COPY.asocEstado.body, COPY.consentimiento.body, COPY.asoc.prompts.a_nombre].map((t) => renderPlainText(fillOutMessage({ body: t }, ong)));
  blocks.push(`[alta]\n${alta.join("\n\n")}`);
  // Respuestas propias (Ajustes → Respuestas propias del bot): el modelo las distingue de los temas fijos por el rótulo.
  for (const e of faq.extras ?? []) {
    blocks.push(`[propia:${noTriple(e.titulo)}]\n${noTriple(e.respuesta)}`);
  }
  let out = "";
  for (const b of blocks) {
    const next = out ? `${out}\n\n${b}` : b;
    if (next.length <= BASE_MAX_CHARS) out = next;
  }
  return out;
}
