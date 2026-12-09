export const runtime = "nodejs"; // usa node:crypto
// El bot puede llamar al modelo (hasta 8 s + 2 s de contexto) además del envío a Meta: se declara holgura.
export const maxDuration = 60;

import { findByWebhookKey } from "@/lib/integrations/service";
import { handleMetaGet, handleMetaPost, toResolvedIntegration } from "@/lib/meta/webhook";

// Webhook de Meta por ONG: la clave de la URL identifica la integración (y con ella su App Secret y sus cuentas).
type Ctx = { params: Promise<{ webhookKey: string }> };

async function resolve(ctx: Ctx) {
  const { webhookKey } = await ctx.params;
  return toResolvedIntegration(await findByWebhookKey(webhookKey));
}

export async function GET(request: Request, ctx: Ctx) {
  return handleMetaGet(request, await resolve(ctx));
}

export async function POST(request: Request, ctx: Ctx) {
  return handleMetaPost(request, await resolve(ctx));
}
