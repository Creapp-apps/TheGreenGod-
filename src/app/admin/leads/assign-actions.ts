"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { assignConversation } from "@/app/admin/actions";

export type AssignableStaff = { id: string; full_name: string | null; role: string };

/** Staff asignable (admin y agente). Requiere la policy de directorio de 0005. */
export async function listAssignableStaff(): Promise<AssignableStaff[]> {
  await requireRole("agente");
  const supabase = await createServerClient();
  const { data } = await supabase.from("profiles").select("id, full_name, role").order("full_name");
  return (data ?? []) as AssignableStaff[];
}

/** Asigna a otra persona (admin y agente pueden). Reusa assignConversation. */
export async function assignTo(conversationId: string, userId: string): Promise<void> {
  await requireRole("agente");
  await assignConversation(conversationId, userId);
}

/** "Tomar": asignarse a uno mismo y pasar la conversación a humano (apaga el bot). */
export async function claimConversation(conversationId: string): Promise<{ ok: boolean; error?: string }> {
  const me = await requireRole("agente");
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("conversations")
    .update({ assigned_to: me.id, handled_by: "human", bot_active: false })
    .eq("id", conversationId);
  if (error) return { ok: false, error: "No se pudo tomar la conversación." };
  revalidatePath("/admin/leads");
  return { ok: true };
}
