import type { createAdminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof createAdminClient>;

export const REDACTED_TEXT = "[dato de salud omitido]";

/**
 * Privacidad: el diagnóstico (dato de salud) vive solo en el borrador. Reemplaza el texto del mensaje
 * entrante y el preview de la conversación (que, a esta altura, es ese mismo mensaje).
 * Best-effort: no lanza y los logs nunca incluyen texto ni valores.
 */
export async function redactInboundText(
  db: Db,
  conversationId: string,
  messageExternalId: string | null,
): Promise<void> {
  if (!messageExternalId) return;
  try {
    const { data, error } = await db
      .from("messages")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("external_id", messageExternalId)
      .maybeSingle();
    if (error) throw new Error("select");
    const id = (data as { id: string } | null)?.id;
    if (!id) return;
    const m = await db.from("messages").update({ text: REDACTED_TEXT }).eq("id", id);
    if (m.error) throw new Error("update messages");
    const c = await db.from("conversations").update({ last_message_preview: REDACTED_TEXT }).eq("id", conversationId);
    if (c.error) throw new Error("update conversations");
  } catch (e) {
    console.error("[bot] no se pudo omitir el texto de salud del historial", e instanceof Error ? e.message : "error");
  }
}
