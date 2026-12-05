import type { TenantDb } from "@/lib/tenant/db";

export const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

// Offset (ms) de `tz` en el instante `utcMs`: (wall local interpretado como UTC) - utcMs.
function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Wall time local (`YYYY-MM-DD`, `HH:MM`) en `tz` -> instante UTC.
 * Algoritmo: tratar el wall como UTC, derivar el offset de `tz` en ese instante,
 * restarlo, y refinar una vez con el offset del instante resultante (cubre cruces de DST).
 * En transiciones DST un wall puede no existir (spring-forward) o ser ambiguo
 * (fall-back); se resuelve de forma determinística, sin error. Argentina no tiene
 * DST desde 2009 (offset fijo -03), pero el helper generaliza.
 */
export function zonedTimeToUtc(wall: { date: string; time: string }, tz: string): Date {
  const [y, mo, d] = wall.date.split("-").map(Number);
  const [h, mi] = wall.time.split(":").map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi, 0);
  const guess = wallAsUtc - tzOffsetMs(wallAsUtc, tz);
  const refined = wallAsUtc - tzOffsetMs(guess, tz);
  return new Date(refined);
}

/** Primer instante del mes calendario de `at` en la zona `tz`. */
export async function monthStartUtc(at: Date, tz: string): Promise<Date> {
  const ym = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(at).slice(0, 7);
  return zonedTimeToUtc({ date: `${ym}-01`, time: "00:00" }, tz);
}

export function resolveTz(settingsValue: unknown): string {
  if (settingsValue && typeof settingsValue === "object") {
    const tz = (settingsValue as { tz?: unknown }).tz;
    if (typeof tz === "string" && tz.trim() !== "") return tz;
  }
  return DEFAULT_TZ;
}

/**
 * Zona horaria del club. Con `db` (TenantDb de la ONG del Host: sitio público y bot) lee con ese cliente;
 * sin `db` usa la sesión del panel (RLS). `import type`: este módulo no arrastra código server-only.
 */
export async function getClubTz(db?: TenantDb): Promise<string> {
  if (db) {
    const { data } = await db.from("business_settings").select("value").eq("key", "business_hours").maybeSingle();
    return resolveTz((data as { value?: unknown } | null)?.value);
  }
  // Import dinámico: next/headers no debe cargarse en tests de los helpers puros.
  const { createServerClient } = await import("@/lib/supabase/server");
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("business_settings")
    .select("value")
    .eq("key", "business_hours")
    .maybeSingle();
  return resolveTz(data?.value);
}
