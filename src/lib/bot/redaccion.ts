import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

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
    const run = async (table: string, patch: Record<string, string>, rowId: string) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await db.from(table).update(patch).eq("id", rowId);
        if (!r.error) return true;
      }
      return false;
    };
    const m = await run("messages", { text: REDACTED_TEXT }, id);
    const c = await run("conversations", { last_message_preview: REDACTED_TEXT }, conversationId);
    return m && c;
  } catch {
    return false;
  }
}
