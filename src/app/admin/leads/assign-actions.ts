"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { assignConversation } from "@/app/admin/actions";

/** Asigna a otra persona (admin y agente pueden). Reusa assignConversation. */
export async function assignTo(conversationId: string, userId: string): Promise<void> {
  await assignConversation(conversationId, userId);
}

/** "Tomar": asignarse a uno mismo y pasar la conversación a humano (apaga el bot). */
export async function claimConversation(conversationId: string): Promise<{ ok: boolean; error?: string }> {
  const me = await requirePermission("bandeja");
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("conversations")
    .update({ assigned_to: me.id, handled_by: "human", bot_active: false })
    .eq("id", conversationId)
    .select("id");
  // RLS que bloquea devuelve 0 filas sin error.
  if (error || !data || data.length === 0) return { ok: false, error: "No se pudo tomar la conversación." };
  revalidatePath("/admin/leads");
  return { ok: true };
}
