// Mensaje de cierre en el chat de WhatsApp cuando se registra la firma. Best-effort:
// nunca lanza ni cambia el resultado de la firma. Nunca se loguean ids, teléfonos ni textos.
import { getOngTextVars } from "@/lib/brand/ong-text";
import { COPY } from "@/lib/bot/copy";
import { fillOutMessage, renderPlainText, type OutMessage } from "@/lib/bot/out-message";
import { recordOutbound } from "@/lib/meta/inbox";
import { sendMessageForTenant } from "@/lib/meta/send-for-tenant";
import type { Channel } from "@/lib/meta/types";
import type { TenantDb } from "@/lib/tenant/db";

/** `tenantId` es obligatorio: la bandeja se escribe en la ONG del cliente de datos. */
type Db = Pick<TenantDb, "from" | "tenantId">;

// Meta rechaza texto libre pasadas 24 h del último mensaje del paciente: dejamos 1 h de margen.
export const VENTANA_MS = 23 * 3600_000;

export type ConfirmacionDeps = {
  send: (channel: Channel, to: string, m: OutMessage) => Promise<{ ok: boolean; messageId?: string }>;
  record: (p: { conversationId: string; text: string; messageExternalId?: string | null }) => Promise<void>;
  now: () => Date;
};

/** Dependencias reales: la bandeja se escribe en la ONG del cliente de datos (getTenantDb expone `tenantId`). */
function realDeps(tenantId: string): ConfirmacionDeps {
  return { send: (channel, to, m) => sendMessageForTenant(tenantId, channel, to, m), record: (p) => recordOutbound(tenantId, p), now: () => new Date() };
}

export async function enviarConfirmacionFirma(
  db: Db,
  conversationId: string,
  injected?: ConfirmacionDeps,
): Promise<"sent" | "skipped" | "failed"> {
  try {
    // Sin deps inyectadas hace falta la ONG del cliente: sin ella no se envía nada (falla cerrado).
    if (!injected && !db.tenantId) throw new Error("sin ONG");
    const deps = injected ?? realDeps(db.tenantId as string);
    const { data: conv } = await db
      .from("conversations")
      .select("channel, external_id, last_inbound_at")
      .eq("id", conversationId)
      .maybeSingle();
    if (!conv || conv.channel !== "whatsapp" || !conv.external_id || !conv.last_inbound_at) return "skipped";
    const last = new Date(conv.last_inbound_at).getTime();
    if (!Number.isFinite(last) || deps.now().getTime() - last > VENTANA_MS) return "skipped";

    // Sin ONG (deps inyectadas sin tenantId, solo en tests) → nombre neutro; nunca el de otra ONG.
    const ong = await getOngTextVars(db.tenantId ?? "");
    const m: OutMessage = fillOutMessage({ body: COPY.asoc.firmaConfirmada }, ong);
    const res = await deps.send("whatsapp", conv.external_id, m);
    if (!res.ok) {
      console.error("[asociacion] no se pudo enviar la confirmación de firma");
      return "failed";
    }
    await deps.record({ conversationId, text: renderPlainText(m), messageExternalId: res.messageId ?? null });
    return "sent";
  } catch {
    console.error("[asociacion] no se pudo enviar la confirmación de firma");
    return "failed";
  }
}
