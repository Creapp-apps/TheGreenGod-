import type { TenantDb } from "@/lib/tenant/db";
import type { BotStateId } from "./flow.types";
import type { ContextLine } from "./interpreter";

type Db = TenantDb;

// Estados donde se arma historial para el intérprete. Nunca incluye los de
// datos de salud (pasos a_* / t_*).
export const CONTEXT_STATES: ReadonlySet<BotStateId> = new Set<BotStateId>([
  "menu",
  "asoc_estado",
  "consentimiento",
  "consultas",
  "consulta_tema",
  "guias",
]);

const MAX_IN = 300;
const MAX_OUT = 120;

/** Últimos mensajes de la conversación, en orden cronológico (más viejo primero). */
export async function loadRecentContext(db: Db, conversationId: string, limit = 6): Promise<ContextLine[]> {
  try {
    const { data, error } = await db
      .from("messages")
      .select("direction, text")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    const lines: ContextLine[] = [];
    for (const row of data as { direction: string; text: string | null }[]) {
      if (!row.text || !row.text.trim()) continue;
      if (row.direction === "in") {
        lines.push({ from: "persona", text: row.text.slice(0, MAX_IN) });
      } else {
        // Del bot solo la primera línea, para no arrastrar menús largos.
        const first = row.text.split("\n").find((l) => l.trim()) ?? "";
        if (first) lines.push({ from: "bot", text: first.slice(0, MAX_OUT) });
      }
    }
    return lines.reverse();
  } catch {
    return [];
  }
}
