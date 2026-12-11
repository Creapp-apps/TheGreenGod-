import type { OutMessage } from "./out-message";

/** Pasos de datos de la asociación (handlers en la Tarea 8). */
export const ASOC_STEP_IDS = [
  /** Todos los datos juntos, en un solo mensaje (lista «Campo: valor»). Los pasos a_nombre… quedan para corregir de a uno. */
  "a_datos",
  "a_nombre",
  "a_nacimiento",
  "a_dni",
  "a_email",
  "a_telefono",
  "a_codigo",
  "a_domicilio",
  "a_localidad",
  "a_provincia",
  "a_medico",
  "a_matricula",
  "a_diagnostico",
  "a_resumen",
  "a_corregir",
  "a_firma",
] as const;
export type AsocStepId = (typeof ASOC_STEP_IDS)[number];

/** Pasos de reserva de turno (handlers en la Tarea 9). */
export const TURNO_STEP_IDS = [
  "t_medico",
  "t_dia",
  "t_hora",
  "t_nombre",
  "t_dni",
  "t_email",
  "t_telefono",
  "t_confirmar",
] as const;
export type TurnoStepId = (typeof TURNO_STEP_IDS)[number];

export const STATIC_STATE_IDS = ["menu", "asoc_estado", "consentimiento", "guias", "consultas", "consulta_tema", "otra_consulta", "ofrecer_humano", "handoff", "fin"] as const;
export type StaticStateId = (typeof STATIC_STATE_IDS)[number];

export type BotStateId = StaticStateId | AsocStepId | TurnoStepId;

/** Todos los ids de estado conocidos. */
export const BOT_STATE_IDS: readonly BotStateId[] = [...STATIC_STATE_IDS, ...ASOC_STEP_IDS, ...TURNO_STEP_IDS];

/** Guard: ¿es un id de estado conocido? (para valores que vienen de JSON guardado). */
export function isBotStateId(x: unknown): x is BotStateId {
  return typeof x === "string" && (BOT_STATE_IDS as readonly string[]).includes(x);
}

/** Opción que el NLU puede reconocer en texto libre (id del botón/fila + su título). */
export type BotOption = { id: string; label: string };

/** Nodo estático: el mensaje que se envía al entrar (o reenviar) el estado. */
export type BotNode = { id: StaticStateId; message: OutMessage };
