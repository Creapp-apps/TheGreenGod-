import type { TenantDb } from "@/lib/tenant/db";

type Db = TenantDb;

export type InterpreterSettings = { enabled: boolean; conversational: boolean };

/**
 * Config del intérprete contextual para esta ONG (UNA sola lectura de `business_settings`).
 * - `BOT_INTERPRETER=off` apaga todo, sin consultar la db (ambos false).
 * - `enabled` requiere fila `bot_interpreter` con `enabled === true` (estrictamente booleano).
 * - `conversational` requiere además `conversational === true` en la misma fila y que `BOT_CONVERSATIONAL`
 *   no sea `off`. Nunca es true si `enabled` es false.
 * Sin fila, valor inválido o error de lectura => ambos false.
 */
export async function loadInterpreterSettings(db: Db): Promise<InterpreterSettings> {
  const off = { enabled: false, conversational: false };
  if (process.env.BOT_INTERPRETER === "off") return off;
  try {
    const { data } = await db.from("business_settings").select("value").eq("key", "bot_interpreter").maybeSingle();
    const v = (data as { value?: { enabled?: unknown; conversational?: unknown } } | null)?.value;
    // Comportamiento nativo del bot: prendido salvo que se apague a propósito (`enabled: false` en la fila o BOT_INTERPRETER=off).
    if (v?.enabled === false) return off;
    return { enabled: true, conversational: v?.conversational !== false && process.env.BOT_CONVERSATIONAL !== "off" };
  } catch {
    return off;
  }
}

/** ¿Está activo el intérprete contextual para esta ONG? (ver `loadInterpreterSettings`). */
export async function loadInterpreterEnabled(db: Db): Promise<boolean> {
  return (await loadInterpreterSettings(db)).enabled;
}
