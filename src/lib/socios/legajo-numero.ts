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
    // Se leen los legajos de los socios más recientes y el máximo se calcula acá (sin operadores JSON de PostgREST).
    const { data } = await db.from("members").select("legajo").order("created_at", { ascending: false }).limit(1000);
    const nums = ((data ?? []) as unknown as { legajo: { numero?: unknown } | null }[]).map((r) => (typeof r.legajo?.numero === "string" ? r.legajo.numero : null));
    const numero = nextNumero(nums);
    return { ...member, legajo: { ...(member.legajo ?? {}), numero } };
  } catch {
    return member;
  }
}
