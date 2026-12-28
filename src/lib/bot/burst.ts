import type { TenantDb } from "@/lib/tenant/db";

type Db = TenantDb;

export type BurstResult = { action: "skip" } | { action: "run"; text: string };

const MAX_TEXT = 1000;
const MAX_PENDING = 20;

function configuredWaitMs(): number {
  const raw = process.env.BOT_BURST_MS;
  if (raw === undefined || raw.trim() === "") return 3000;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10_000) : 0;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Row = { id: string; external_id: string | null; text: string | null; created_at: string };

/** Une los textos pendientes: sin vacíos, sin «,»/«.» finales (evita «,.»), tope de largo. */
export function joinBurst(texts: string[], sep = ". "): string {
  const parts = texts
    .map((t) => t.trim().replace(/[,.\s]+$/u, "").trim())
    .filter(Boolean);
  return Array.from(parts.join(sep)).slice(0, MAX_TEXT).join("");
}

/**
 * Junta ráfagas: espera `waitMs` y, si después de este mensaje llegó otro de la misma ráfaga, se saltea (el último
 * request responde por todos). Si este es el último, devuelve los textos pendientes unidos.
 * Cualquier error cae al camino de siempre (correr con el texto original): nunca se pierde un mensaje por esto.
 */
export async function coalesceBurst(
  db: Db,
  conversationId: string,
  inboundMessageId: string,
  originalText: string,
  // noWait: no duerme pero sigue juntando (sondeo: los mensajes de la ráfaga ya están guardados). BOT_BURST_MS=0 sigue apagando todo.
  opts: { waitMs?: number; noWait?: boolean; /** separador de los textos juntados: «\n» en la lista de datos (una línea por mensaje) */ sep?: string; sleep?: (ms: number) => Promise<void> } = {},
): Promise<BurstResult> {
  const waitMs = opts.waitMs ?? configuredWaitMs();
  if (!(waitMs > 0)) return { action: "run", text: originalText };
  try {
    if (!opts.noWait) await (opts.sleep ?? realSleep)(waitMs);

    const { data: outs, error: e1 } = await db
      .from("messages")
      .select("created_at")
      .eq("conversation_id", conversationId)
      .eq("direction", "out")
      .order("created_at", { ascending: false })
      .limit(1);
    if (e1) throw new Error(e1.message);
    const lastOut = (outs as { created_at: string }[] | null)?.[0]?.created_at;

    let q = db
      .from("messages")
      .select("id, external_id, text, created_at")
      .eq("conversation_id", conversationId)
      .eq("direction", "in");
    if (lastOut) q = q.gt("created_at", lastOut);
    const { data, error: e2 } = await q.order("created_at", { ascending: true }).order("id", { ascending: true }).limit(MAX_PENDING);
    if (e2) throw new Error(e2.message);

    const rows = ((data as Row[] | null) ?? []).filter((r) => r.text && r.text.trim());
    const mine = rows.find((r) => r.external_id === inboundMessageId);
    if (mine) {
      const newer = rows.some((r) => r.created_at > mine.created_at || (r.created_at === mine.created_at && r.id > mine.id));
      if (newer) {
        console.info("[bot-burst]", { action: "skip", pending: rows.length });
        return { action: "skip" };
      }
    }
    const text = rows.length > 1 && mine ? joinBurst(rows.map((r) => r.text as string), opts.sep) : originalText;
    console.info("[bot-burst]", { action: "run", pending: rows.length });
    return { action: "run", text: text || originalText };
  } catch (e) {
    console.error("[bot-burst] error, se procesa sin juntar", e instanceof Error ? e.message : e);
    return { action: "run", text: originalText };
  }
}
