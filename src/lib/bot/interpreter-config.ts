import type { TenantDb } from "@/lib/tenant/db";

type Db = TenantDb;

/**
 * ¿Está activo el intérprete contextual para esta ONG?
 * - `BOT_INTERPRETER=off` apaga todo, sin consultar la db.
 * - Requiere fila `bot_interpreter` en `business_settings` con `enabled === true`
 *   (estrictamente booleano). Sin fila, valor inválido o error de lectura => false.
 */
export async function loadInterpreterEnabled(db: Db): Promise<boolean> {
  if (process.env.BOT_INTERPRETER === "off") return false;
  try {
    const { data } = await db.from("business_settings").select("value").eq("key", "bot_interpreter").maybeSingle();
    const v = (data as { value?: { enabled?: unknown } } | null)?.value;
    return v?.enabled === true;
  } catch {
    return false;
  }
}
