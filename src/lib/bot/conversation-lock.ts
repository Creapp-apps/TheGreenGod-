import type { TenantDb } from "@/lib/tenant/db";

/** Vigencia del lock: si el proceso muere sin soltarlo, vence solo. */
export const LOCK_TTL_MS = 60_000;
/** Espera máxima para tomar el lock antes de seguir igual (mejor un mensaje de más que ninguno). */
const LOCK_WAIT_MS = 25_000;
const POLL_MS = 250;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Serializa el trabajo sobre UNA conversación. Toma el lock con compare-and-set sobre `bot_lock_until`
 * (libre o vencido) y lo suelta al terminar, solo si sigue siendo el nuestro. Si no lo consigue en
 * `LOCK_WAIT_MS` (lock colgado), corre igual: el TTL lo habría liberado y el bot no debe quedar mudo.
 */
export async function withConversationLock<T>(db: TenantDb, conversationId: string, fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + LOCK_WAIT_MS;
  let mine: string | null = null;
  for (;;) {
    const until = new Date(Date.now() + LOCK_TTL_MS).toISOString();
    try {
      const { data, error } = await db
        .from("conversations")
        .update({ bot_lock_until: until })
        .eq("id", conversationId)
        .or(`bot_lock_until.is.null,bot_lock_until.lt.${new Date().toISOString()}`)
        .select("id");
      if (error) {
        console.error("[bot] lock de conversación no disponible", error.message);
        break; // sin lock (p. ej. columna ausente): se corre sin serializar
      }
      if (data && data.length > 0) {
        mine = until;
        break;
      }
    } catch (e) {
      console.error("[bot] lock de conversación falló", e instanceof Error ? e.message : String(e));
      break;
    }
    if (Date.now() >= deadline) break;
    await sleep(POLL_MS);
  }
  try {
    return await fn();
  } finally {
    if (mine) {
      try {
        await db.from("conversations").update({ bot_lock_until: null }).eq("id", conversationId).eq("bot_lock_until", mine);
      } catch {
        // el TTL lo libera
      }
    }
  }
}
