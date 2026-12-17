import type { TenantDb } from "@/lib/tenant/db";
import type { BotStateId } from "./flow.types";
import type { ContextLine } from "./interpreter";
import { REDACTED_TEXT } from "./redaccion";

type Db = TenantDb;

// Estados donde se arma historial para el intérprete. Nunca incluye los de
// datos de salud (pasos a_* / t_*).
export const CONTEXT_STATES: ReadonlySet<BotStateId> = new Set<BotStateId>([
  "menu",
  "asoc_estado",
  "consentimiento",
  "consultas",
  "consulta_tema",
  "otra_consulta",
  "ofrecer_humano",
  "guias",
]);

const MAX_IN = 300;
const MAX_OUT = 120;

// Recorte seguro por code points: no deja sustitutos sueltos al cortar un emoji.
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join("");

/**
 * Últimos mensajes de la conversación, en orden cronológico (más viejo primero).
 * `since` (ISO) es un límite temporal: nada anterior se lee (así no entra lo
 * tipeado en pasos de datos/salud).
 */
export async function loadRecentContext(db: Db, conversationId: string, limit = 6, since?: string): Promise<ContextLine[]> {
  try {
    const n = Math.max(1, Math.min(limit, 20));
    let q = db.from("messages").select("direction, text").eq("conversation_id", conversationId);
    if (since) q = q.gte("created_at", since);
    const { data, error } = await q.order("created_at", { ascending: false }).limit(n);
    if (error || !data) return [];
    const lines: ContextLine[] = [];
    for (const row of data as { direction: string; text: string | null }[]) {
      if (!row.text || !row.text.trim() || row.text === REDACTED_TEXT) continue;
      if (row.direction === "in") {
        lines.push({ from: "persona", text: cut(row.text, MAX_IN) });
      } else if (row.direction === "out") {
        // Del bot solo la primera línea, para no arrastrar menús largos.
        const first = row.text.split("\n").find((l) => l.trim()) ?? "";
        if (first) lines.push({ from: "bot", text: cut(first, MAX_OUT) });
      }
    }
    return lines.reverse();
  } catch {
    return [];
  }
}

/**
 * Mensajes que el bot mandó en esta conversación desde `sinceIso` (texto completo, tal cual quedó en la bandeja).
 * Sirve para no repetir un mismo mensaje por un doble toque o una ráfaga. Ante cualquier falla, vacío (se manda igual).
 */
export async function recentOutTexts(db: Db, conversationId: string, sinceIso: string): Promise<{ text: string; at: number }[]> {
  try {
    const { data, error } = await db
      .from("messages")
      .select("text, created_at")
      .eq("conversation_id", conversationId)
      .eq("direction", "out")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(12);
    if (error || !data) return [];
    return (data as { text: string | null; created_at: string }[])
      .filter((r) => !!r.text)
      .map((r) => ({ text: r.text as string, at: Date.parse(r.created_at) }));
  } catch {
    return [];
  }
}
