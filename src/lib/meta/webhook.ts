import "server-only";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { readBodyCapped, WEBHOOK_BODY_MAX_BYTES } from "@/lib/http/body";
import { credsFromIntegration, matchesIdentifiers, type MetaCreds } from "@/lib/integrations/meta";
import type { IntegrationRow } from "@/lib/integrations/service";
import type { SecretPayload } from "@/lib/crypto/integration-secrets";
import { raiseTenantAlert } from "@/lib/platform/alerts";
import { handleEvent } from "./receive";
import { verifySignature } from "./verify";

/** Integración de Meta ya resuelta (ONG activa, conectada y con sus tres secretos). */
export type ResolvedIntegration = {
  tenantId: string;
  creds: MetaCreds;
  publicIdentifiers: Record<string, string>;
};

/** Arma la integración resuelta desde la fila; null si no es de Meta, no está conectada o le faltan secretos. */
export function toResolvedIntegration(got: { row: IntegrationRow; secrets: SecretPayload } | null): ResolvedIntegration | null {
  if (!got || got.row.provider !== "meta") return null;
  const creds = credsFromIntegration(got);
  if (!creds) return null;
  return { tenantId: got.row.tenantId, publicIdentifiers: got.row.publicIdentifiers, creds };
}

// Comparación en tiempo constante: se comparan los hashes (largo fijo) para no filtrar el largo del token.
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Clave inexistente, ONG no activa o integración desconectada: respuesta idéntica, sin pistas.
const notFound = () => new Response("Not Found", { status: 404 });

/** Verificación del webhook (Meta hace un GET al configurarlo). */
export function handleMetaGet(request: Request, integration: ResolvedIntegration | null): Response {
  if (!integration) return notFound();
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && token && safeEqual(token, integration.creds.verifyToken)) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

/**
 * Recepción de eventos. La firma se valida con el App Secret de la ONG ANTES de parsear. Con firma válida
 * responde siempre 200 para que Meta no reintente; un payload de otra cuenta se descarta entero.
 */
export async function handleMetaPost(request: Request, integration: ResolvedIntegration | null): Promise<Response> {
  if (!integration) return notFound();
  // Tope de cuerpo ANTES de firmar: un cuerpo enorme no cuesta memoria ni HMAC (413, sin alerta ni dato de la ONG).
  const capped = await readBodyCapped(request, WEBHOOK_BODY_MAX_BYTES);
  if (!capped.ok) return new Response("Payload too large", { status: 413 });
  const raw = capped.text;
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), integration.creds.appSecret)) {
    // Firma inválida repetida sobre la URL de esta ONG: alerta del día (con contador), sin tocar la respuesta.
    await raiseTenantAlert({ kind: "webhook_invalid_signature", severity: "warning", tenantId: integration.tenantId });
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  if (!matchesIdentifiers(payload, integration.publicIdentifiers)) {
    const object = (payload as { object?: unknown } | null)?.object;
    console.error(
      JSON.stringify({
        event: "webhook_identifier_mismatch",
        tenant_id: integration.tenantId,
        object: typeof object === "string" ? object.slice(0, 40) : null,
      }),
    );
    await raiseTenantAlert({
      kind: "webhook_identifier_mismatch",
      severity: "critical",
      tenantId: integration.tenantId,
      meta: { object: typeof object === "string" ? object.slice(0, 40) : "desconocido" },
    });
    return NextResponse.json({ received: true });
  }

  try {
    await handleEvent(integration.tenantId, integration.creds, payload);
  } catch (err) {
    // No devolvemos error a Meta: logueamos (sin payload) y seguimos.
    console.error("[meta webhook]", err instanceof Error ? err.message : "error");
  }
  return NextResponse.json({ received: true });
}
