import type { ConnectionStatus, EndReason } from "@/lib/mcp/types";

export const STATUS_LABEL: Record<ConnectionStatus, string> = {
  pendiente: "Esperando autorización",
  activa: "Activa",
  revocada: "Revocada",
  vencida: "Vencida",
};

export const END_REASON_LABEL: Record<EndReason, string> = {
  cierre_sesion: "Cierre de sesión",
  inactividad_web: "Inactividad en el panel",
  inactividad_mcp: "Sin pedidos del asistente",
  manual: "Revocada por la persona",
  presidencia: "Revocada por Presidencia",
  vida_maxima: "Llegó a las 8 h",
  desactivado: "MCP o cuenta desactivados",
};

export const RESULT_LABEL = { ok: "Correcto", denegado: "Denegado", error: "Error" } as const;

export type ConnView = {
  id: string;
  persona: string;
  mia: boolean;
  etiqueta: string;
  estado: ConnectionStatus;
  creada: string;
  autorizada: string | null;
  ultimoUso: string | null;
  cliente: string | null;
  ip: string | null;
  pedidos: number;
  terminada: string | null;
  motivo: EndReason | null;
  inusual: boolean;
};

export type AuditView = { id: string; fecha: string; persona: string; herramienta: string; resultado: "ok" | "denegado" | "error"; filas: number; ms: number; ip: string | null; salud: boolean };

export const fmt = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(iso)) : "—";
