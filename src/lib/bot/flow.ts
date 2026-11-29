import type { BotNode, BotStateId } from "./flow.types";

/**
 * Árbol de conversación del bot (spec §7.2) como datos puros.
 * Decisiones de transición:
 * - inicio -> menu (opción única "Continuar").
 * - menu 1-3 -> consentimiento; 4 (otra consulta) -> handoff (humano).
 * - consentimiento: aceptar -> salud; rechazar -> fin. salud nunca es
 *   alcanzable sin pasar por consentimiento (dato sensible, Ley 25.326).
 * - salud / primera_o_renovacion -> siguiente paso; provincia es texto libre
 *   (collects) y avanza por una única opción de continuación.
 * - clasificacion: calificado -> handoff; falta requisito -> seguimiento.
 * - handoff / seguimiento -> fin (nodos terminales sin opciones).
 */
export const BOT_FLOW: Record<BotStateId, BotNode> = {
  inicio: {
    id: "inicio",
    prompt:
      "Hola, te damos la bienvenida. Te acompañamos con la gestión del REPROCANN y la asociación al cultivo solidario.",
    options: [{ id: "continuar", label: "Continuar", next: "menu" }],
  },
  menu: {
    id: "menu",
    prompt: "¿Qué querés hacer? Elegí una de las siguientes opciones.",
    options: [
      { id: "tramitar", label: "Tramitar REPROCANN por primera vez", next: "consentimiento" },
      { id: "renovar", label: "Renovar REPROCANN", next: "consentimiento" },
      { id: "asociarme", label: "Ya tengo REPROCANN: quiero asociarme al cultivo solidario", next: "consentimiento" },
      { id: "otra_consulta", label: "Otra consulta", next: "handoff" },
    ],
  },
  consentimiento: {
    id: "consentimiento",
    prompt:
      "Para gestionar tu trámite necesitamos pedirte algunos datos personales y de salud. Los usamos solo para ese fin, y necesitamos tu conformidad previa, conforme a la Ley 25.326 de Protección de Datos Personales. Podés retirar tu consentimiento cuando quieras. ¿Aceptás que tratemos tus datos?",
    options: [
      { id: "acepto", label: "Acepto", next: "salud" },
      { id: "no_acepto", label: "No acepto", next: "fin" },
    ],
  },
  salud: {
    id: "salud",
    prompt:
      "¿Tenés un diagnóstico o un médico que te haya indicado el uso de cannabis medicinal? Si querés, contanos brevemente de qué se trata.",
    options: [
      { id: "si", label: "Sí", next: "primera_o_renovacion" },
      { id: "no", label: "No", next: "primera_o_renovacion" },
    ],
    collects: "salud",
    sensitive: true,
  },
  primera_o_renovacion: {
    id: "primera_o_renovacion",
    prompt: "¿Es la primera vez que tramitás el REPROCANN o se trata de una renovación?",
    options: [
      { id: "primera_vez", label: "Primera vez", next: "provincia" },
      { id: "renovacion", label: "Renovación", next: "provincia" },
    ],
  },
  provincia: {
    id: "provincia",
    prompt: "¿En qué provincia vivís?",
    options: [{ id: "continuar", label: "Continuar", next: "clasificacion" }],
    collects: "provincia",
  },
  clasificacion: {
    id: "clasificacion",
    prompt: "Gracias. Estamos revisando la información que nos brindaste.",
    options: [
      { id: "calificado", label: "Cumple los requisitos", next: "handoff" },
      { id: "falta_requisito", label: "Falta algún requisito", next: "seguimiento" },
    ],
  },
  handoff: {
    id: "handoff",
    prompt:
      "Gracias. Una persona de nuestro equipo continuará con tu caso y se pondrá en contacto con vos a la brevedad.",
  },
  seguimiento: {
    id: "seguimiento",
    prompt:
      "Gracias por tu información. Para avanzar falta completar algún requisito. Nuestro equipo te va a escribir para acompañarte con los próximos pasos.",
  },
  fin: {
    id: "fin",
    prompt: "Quedamos a disposición. Cuando quieras retomar la gestión, escribinos nuevamente.",
  },
};

export function getNode(id: BotStateId): BotNode {
  return BOT_FLOW[id];
}
