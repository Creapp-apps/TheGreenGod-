// Estado de la declaración jurada de una persona, calculado a partir del enlace de firma (asociacion_borradores) y de su firma
// en el lead. Es una función pura: la usan el tablero de Incorporación y el panel de control de declaraciones.

export type DjEstado = "sin_generar" | "vigente" | "vencida" | "firmada" | "dada_de_baja" | "bloqueada";
export type DjEvento = { e: "generado" | "dado_de_baja" | "firmada" | "bloqueado"; at: string; by?: string | null; exp?: string };

export type DjLinkRow = {
  token_hash?: string | null;
  expires_at?: string | null;
  used_at?: string | null;
  code_attempts?: number | null;
  link_issued_at?: string | null;
  link_revoked_at?: string | null;
  link_log?: unknown;
};

export type DjLinkStatus = {
  estado: DjEstado;
  generadaAt: string | null;
  venceAt: string | null;
  bajaAt: string | null;
  firmadaAt: string | null;
  eventos: DjEvento[];
};

export const DJ_LOG_MAX = 30;
const MAX_ATTEMPTS = 5;

export function parseLog(v: unknown): DjEvento[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is DjEvento => !!x && typeof x === "object" && typeof (x as DjEvento).e === "string" && typeof (x as DjEvento).at === "string")
    .slice(-DJ_LOG_MAX);
}

/** Agrega un evento al historial, conservando los últimos DJ_LOG_MAX. */
export function appendLog(current: unknown, entry: DjEvento): DjEvento[] {
  return [...parseLog(current), entry].slice(-DJ_LOG_MAX);
}

export function djLinkStatus(row: DjLinkRow | null | undefined, signedAt: string | null, now: Date = new Date()): DjLinkStatus {
  const eventos = parseLog(row?.link_log);
  const base = { generadaAt: row?.link_issued_at ?? null, venceAt: row?.expires_at ?? null, bajaAt: row?.link_revoked_at ?? null, firmadaAt: signedAt, eventos };
  if (signedAt) return { ...base, estado: "firmada" };
  if (!row) return { ...base, estado: "sin_generar" };
  const hasToken = !!row.token_hash;
  if (!hasToken) {
    if (row.link_revoked_at) return { ...base, estado: "dada_de_baja" };
    if ((row.code_attempts ?? 0) >= MAX_ATTEMPTS) return { ...base, estado: "bloqueada" };
    return { ...base, estado: "sin_generar" };
  }
  const expired = !row.expires_at || now.getTime() >= new Date(row.expires_at).getTime();
  return { ...base, estado: expired ? "vencida" : "vigente" };
}

export const DJ_ESTADO_LABEL: Record<DjEstado, string> = {
  sin_generar: "Sin generar",
  vigente: "Vigente",
  vencida: "Vencida",
  firmada: "Firmada",
  dada_de_baja: "Dada de baja",
  bloqueada: "Bloqueada",
};

export const DJ_EVENTO_LABEL: Record<DjEvento["e"], string> = {
  generado: "Enlace generado",
  dado_de_baja: "Enlace dado de baja",
  firmada: "Declaración firmada",
  bloqueado: "Enlace bloqueado (5 códigos incorrectos)",
};
