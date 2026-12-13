// Reglas puras del traslado de pacientes entre médicos (sin base de datos): fáciles de probar.

export const TRANSFER_MAX = 500;

export type TransferEntry = { at: string; by: string | null; by_name: string | null; from: string | null; from_name: string | null; to: string; to_name: string | null };

/** Médicos que delegan al paciente: todos los que hoy lo ven (tratante, turnos, trámites) y los que ya lo habían delegado, menos el destino. */
export function delegatedAfter(previous: readonly string[], seeing: Iterable<string>, to: string): string[] {
  const out = new Set<string>(previous);
  for (const d of seeing) out.add(d);
  out.delete(to);
  return [...out];
}

export function asTransferLog(v: unknown): TransferEntry[] {
  return Array.isArray(v) ? (v as TransferEntry[]).filter((e) => e && typeof e.at === "string" && typeof e.to === "string") : [];
}

/** Trámite abierto = todavía se gestiona (los rechazados y vencidos quedan como historia). */
export const isOpenCase = (status: string) => status !== "rechazado" && status !== "vencido";
