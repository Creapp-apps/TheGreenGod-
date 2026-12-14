import "server-only";
import { checkRedeem } from "./flow";
import { getMcpSettings } from "../settings";
import { noticeAuthorized } from "../notices";
import { redeemPending } from "../store";
import { generateToken } from "../token";

export type TokenResult = { status: 200; body: { access_token: string; token_type: "Bearer"; expires_in: number } } | { status: 400; body: { error: string; error_description?: string } };

const err = (error: string, error_description?: string): TokenResult => ({ status: 400, body: { error, error_description } });

/** Endpoint de canje: código + PKCE → credencial de la conexión. Sin refresh token: al vencer hay que volver a autorizar. */
export async function redeemCode(a: { tenantId: string; form: Record<string, string | undefined>; origin: string }): Promise<TokenResult> {
  if (a.form.grant_type !== "authorization_code") return err("unsupported_grant_type");
  const check = checkRedeem(a.form, a.origin);
  if (!check.ok) return err(check.error);
  const settings = await getMcpSettings(a.tenantId);
  if (!settings.enabled) return err("invalid_grant", "El MCP está desactivado para esta organización.");
  const { token, hash } = generateToken();
  const conn = await redeemPending({ tenantId: a.tenantId, id: check.connectionId, tokenHash: hash, consentVersion: check.meta.cv, ip: check.meta.ip, userAgent: check.meta.ua, webSessionId: check.meta.ws });
  // Ya canjeado, vencido o revocado: el código no sirve (un solo uso).
  if (!conn) return err("invalid_grant");
  await noticeAuthorized(a.tenantId, conn.user_id, conn.label).catch(() => {});
  return { status: 200, body: { access_token: token, token_type: "Bearer", expires_in: settings.limits.maxLifeMin * 60 } };
}
