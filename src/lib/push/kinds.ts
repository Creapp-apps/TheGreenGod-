import { canAny, type Role } from "@/lib/auth/permissions";

// Avisos push del panel. Cada persona activa los suyos en cada dispositivo (Notificaciones, en el menú y en Ajustes).
export const PUSH_KINDS = ["mensaje", "conversacion", "derivacion", "turno", "firma"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];
export type PushPrefs = Record<PushKind, boolean>;

export const PUSH_KIND_COPY: Record<PushKind, { label: string; hint: string }> = {
  mensaje: { label: "Mensajes nuevos", hint: "Cuando una persona escribe en un chat que atiende el equipo." },
  conversacion: { label: "Conversaciones nuevas", hint: "Cuando alguien escribe por primera vez." },
  derivacion: { label: "Derivaciones a una persona", hint: "Cuando el bot pasa un chat al equipo." },
  turno: { label: "Turnos médicos nuevos", hint: "Cuando se reserva un turno, por la web o por el bot." },
  firma: { label: "Declaraciones juradas firmadas", hint: "Cuando una persona firma su declaración jurada online y su trámite está listo para finalizar." },
};

export const EMPTY_PREFS: PushPrefs = { mensaje: false, conversacion: false, derivacion: false, turno: false, firma: false };

/** Qué avisos le corresponden a cada rol (los mismos permisos que dan acceso a esas pantallas). */
export function pushKindsFor(role: Role): PushKind[] {
  const out: PushKind[] = [];
  if (canAny(role, ["bandeja"])) out.push("mensaje", "conversacion", "derivacion");
  if (canAny(role, ["turnos.todos", "turnos.propios"])) out.push("turno");
  if (canAny(role, ["socios.editar"])) out.push("firma");
  return out;
}

export function parsePrefs(raw: unknown): PushPrefs {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  return {
    mensaje: o?.mensaje === true,
    conversacion: o?.conversacion === true,
    derivacion: o?.derivacion === true,
    turno: o?.turno === true,
    // Los dispositivos activados antes de que existiera este aviso heredan lo que tienen para las derivaciones.
    firma: o && "firma" in o ? o.firma === true : o?.derivacion === true,
  };
}
