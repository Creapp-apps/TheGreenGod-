import type { ApptEvent, ApptStatus } from "@/lib/turnos/types";

const ERRORS: Record<string, string> = {
  slot_ocupado: "Ese horario ya fue reservado. Elegí otro.",
  slot_pasado: "Ese horario ya pasó. Elegí uno futuro.",
  slot_invalido: "El horario elegido no está disponible en la agenda del médico.",
  medico_inactivo: "El médico está inactivo y no admite turnos nuevos.",
  medico_no_encontrado: "No encontramos al médico.",
  agenda_error: "No pudimos leer la agenda del médico. Probá de nuevo.",
  no_autorizado: "Tu sesión venció. Volvé a iniciar sesión.",
  contacto_error: "No pudimos crear o encontrar el contacto. Revisá los datos.",
  transicion_invalida: "Ese cambio de estado no está permitido para el turno.",
  url_invalida: "El link de videollamada debe empezar con http:// o https://.",
  no_encontrado: "No encontramos el turno.",
};

export function errorMessage(code?: string): string {
  return (code && ERRORS[code]) || "Ocurrió un error. Probá de nuevo.";
}

export const STATUS_LABEL: Record<ApptStatus, string> = {
  pendiente_pago: "Pendiente de pago",
  confirmado: "Confirmado",
  atendido: "Atendido",
  cancelado: "Cancelado",
  ausente: "Ausente",
};

export const EVENT_LABEL: Record<ApptEvent, string> = {
  confirmar: "Confirmar",
  atender: "Atendido",
  ausente: "Ausente",
  cancelar: "Cancelar",
};

/** Eventos permitidos según el estado (espejo de lib/turnos/status). */
export function allowedEvents(status: ApptStatus): ApptEvent[] {
  if (status === "pendiente_pago") return ["confirmar", "cancelar"];
  if (status === "confirmado") return ["atender", "ausente", "cancelar"];
  return [];
}

export function formatTime(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export function formatDay(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
}

/** Clave de día local YYYY-MM-DD en tz. */
export function dayKey(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
}

export function slotLabel(startsAt: string, endsAt: string, tz: string): string {
  return `${formatTime(startsAt, tz)} - ${formatTime(endsAt, tz)}`;
}

const ORIGIN_BADGES: Record<string, { label: string }> = {
  web: { label: "Web" },
  whatsapp: { label: "WhatsApp" },
};

/** Distintivo de origen del turno (null si no corresponde mostrar uno). */
export function originBadge(origin: string): { label: string } | null {
  return ORIGIN_BADGES[origin] ?? null;
}
