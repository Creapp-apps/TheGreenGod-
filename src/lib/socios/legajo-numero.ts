import type { TenantDb } from "@/lib/tenant/db";

/** Próximo N° de legajo: correlativo de 4 cifras (0001, 0002…). Mira solo los números que ya son de hasta 4 dígitos. Puro y testeable. */
export function nextNumero(existing: (string | null | undefined)[]): string {
  const max = existing.reduce((m, v) => (v && /^\d{1,4}$/.test(v.trim()) ? Math.max(m, +v) : m), 0);
  return String(max + 1).padStart(4, "0");
}

/** Asigna el N° de legajo si el socio todavía no lo tiene. Mejor esfuerzo: si la consulta falla, queda sin número (se puede cargar a mano). */
export async function withLegajoNumero<T extends { legajo?: Record<string, string | undefined> }>(db: TenantDb, member: T): Promise<T> {
  if (member.legajo?.numero?.trim()) return member;
  try {
    // Consulta con alias y operadores JSON de PostgREST: se tipa a mano para no recargar el tipado del cliente.
    const q = (db as unknown as { from: (t: string) => { select: (c: string) => { not: (c: string, op: string, v: null) => { order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown }> } } } } }).from("members");
    const { data } = await q.select("n:legajo->>numero").not("legajo->>numero", "is", null).order("legajo->>numero", { ascending: false }).limit(200);
    const numero = nextNumero(((data ?? []) as unknown as { n: string | null }[]).map((r) => r.n));
    return { ...member, legajo: { ...(member.legajo ?? {}), numero } };
  } catch {
    return member;
  }
}
