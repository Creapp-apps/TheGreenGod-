import type { OutMessage } from "./out-message";

/** Pasos de datos de la asociación (handlers en la Tarea 8). */
export type AsocStepId =
  | "a_nombre"
  | "a_apellido"
  | "a_nacimiento"
  | "a_dni"
  | "a_email"
  | "a_telefono"
  | "a_codigo"
  | "a_tramite"
  | "a_domicilio"
  | "a_localidad"
  | "a_provincia"
  | "a_medico"
  | "a_matricula"
  | "a_diagnostico"
  | "a_resumen"
  | "a_corregir"
  | "a_firma";

/** Pasos de reserva de turno (handlers en la Tarea 9). */
export type TurnoStepId =
  | "t_medico"
  | "t_dia"
  | "t_hora"
  | "t_nombre"
  | "t_dni"
  | "t_email"
  | "t_telefono"
  | "t_confirmar";

export type StaticStateId = "menu" | "asoc_estado" | "consentimiento" | "guias" | "handoff" | "fin";

export type BotStateId = StaticStateId | AsocStepId | TurnoStepId;

/** Opción que el NLU puede reconocer en texto libre (id del botón/fila + su título). */
export type BotOption = { id: string; label: string };

/** Nodo estático: el mensaje que se envía al entrar (o reenviar) el estado. */
export type BotNode = { id: StaticStateId; message: OutMessage };
