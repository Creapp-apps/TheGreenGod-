import "server-only";
import { getMetaCreds } from "@/lib/integrations/meta";
import { markIntegrationError, markIntegrationOk } from "@/lib/integrations/service";
import { bumpUsage, peekUsage } from "@/lib/usage/usage";
import type { OutMessage } from "../bot/out-message";
import { isCredentialFailure } from "./graph-errors";
import { sendMessage, sendReaction, sendText, sendWhatsAppTemplate, type Reaction, type SendResult } from "./send";
import type { Channel } from "./types";

export type TenantSendResult = SendResult | { ok: false; error: "integration_missing" | "limit_reached" };

// Envío por ONG: credenciales propias, tope mensual (messages_out) y estado de la integración según el resultado.
async function run(
  tenantId: string,
  go: (creds: NonNullable<Awaited<ReturnType<typeof getMetaCreds>>>) => Promise<SendResult>,
): Promise<TenantSendResult> {
  const creds = await getMetaCreds(tenantId);
  if (!creds) return { ok: false, error: "integration_missing" };
  // Primero se mira el tope sin sumar; el envío se cuenta solo si salió.
  const usage = await peekUsage(tenantId, "messages_out");
  if (usage.level === "hard") return { ok: false, error: "limit_reached" };
  let res: SendResult;
  try {
    res = await go(creds);
  } catch (e) {
    res = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  try {
    if (res.ok) await markIntegrationOk(tenantId, "meta");
    else if (isCredentialFailure(res)) await markIntegrationError(tenantId, "meta");
    // destinatario inválido, ventana de 24 h, 5xx o red: no es culpa de la credencial
  } catch {
    // el estado es informativo: no rompe el envío
  }
  if (res.ok) {
    try {
      await bumpUsage(tenantId, "messages_out");
    } catch {
      // la medición no rompe un envío que ya salió
    }
  }
  return res;
}

export const sendTextForTenant = (tenantId: string, channel: Channel, recipient: string, text: string) =>
  run(tenantId, (creds) => sendText(creds, channel, recipient, text));

export const sendMessageForTenant = (tenantId: string, channel: Channel, recipient: string, m: OutMessage) =>
  run(tenantId, (creds) => sendMessage(creds, channel, recipient, m));

export const sendReactionForTenant = (tenantId: string, channel: Channel, recipient: string, targetMessageId: string, emoji: Reaction | null) =>
  run(tenantId, (creds) => sendReaction(creds, channel, recipient, targetMessageId, emoji));

export const sendTemplateForTenant = (tenantId: string, recipient: string, template: { name: string; language: string; params: string[]; codeButton?: boolean }) =>
  run(tenantId, (creds) => sendWhatsAppTemplate(creds, recipient, template));
