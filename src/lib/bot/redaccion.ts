import type { TenantDb } from "@/lib/tenant/db";

type Db = Pick<TenantDb, "from">;

export const REDACTED_TEXT = "[dato de salud omitido]";

/**
 * Privacidad: el diagnóstico (dato de salud) vive solo en el borrador. Reemplaza el texto del mensaje
 * entrante y el preview de la conversación (que, a esta altura, es ese mismo mensaje).
 * Devuelve true si quedó omitido o no había nada que omitir; false si falló un paso de DB (tras un reintento).
 * No lanza y nunca loguea texto ni valores.
 */
export async function redactInboundText(
  db: Db,
  conversationId: string,
  messageExternalId: string | null,
): Promise<boolean> {
  if (!messageExternalId) return true;
  try {
    const { data, error } = await db
      .from("messages")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("external_id", messageExternalId)
      .maybeSingle();
    if (error) return false;
    const id = (data as { id: string } | null)?.id;
    if (!id) return true;
    const run = async (update: () => PromiseLike<{ error: unknown }>) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await update();
        if (!r.error) return true;
      }
      return false;
    };
    const m = await run(() => db.from("messages").update({ text: REDACTED_TEXT }).eq("id", id));
    const c = await run(() => db.from("conversations").update({ last_message_preview: REDACTED_TEXT }).eq("id", conversationId));
    return m && c;
  } catch {
    return false;
  }
}
