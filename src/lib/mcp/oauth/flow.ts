import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { readClient, type OAuthClient } from "./clients";
import { sign, verify } from "./signed";

/** Huella del client_id (que puede ser largo): el código no lleva más que esto de él. */
const clientHash = (id: string) => createHash("sha256").update(id).digest("base64url").slice(0, 22);
export const CODE_TTL_MS = 60_000;
const B64URL = /^[A-Za-z0-9_-]{43,128}$/;

export type AuthorizeRequest = { clientId: string; client: OAuthClient; redirectUri: string; codeChallenge: string; state: string | null };
export type AuthorizeCheck = { ok: true; req: AuthorizeRequest } | { ok: false; error: string };

/** El recurso (audiencia) de esta conexión: el propio /api/mcp. */
export const resourceUrl = (origin: string) => `${origin}/api/mcp`;

/** Valida el pedido de autorización (OAuth 2.1 + PKCE S256). Cliente o redirección inválidos: nunca se redirige. */
export function checkAuthorize(q: Record<string, string | undefined>, origin: string): AuthorizeCheck {
  const client = readClient(q.client_id);
  if (!client || !q.client_id) return { ok: false, error: "cliente_invalido" };
  if (!q.redirect_uri || !client.redirectUris.includes(q.redirect_uri)) return { ok: false, error: "redireccion_invalida" };
  if (q.response_type !== "code") return { ok: false, error: "tipo_invalido" };
  if (q.code_challenge_method !== "S256" || !q.code_challenge || !B64URL.test(q.code_challenge)) return { ok: false, error: "pkce_invalido" };
  if (q.resource && q.resource !== resourceUrl(origin)) return { ok: false, error: "recurso_invalido" };
  const state = q.state && q.state.length <= 512 ? q.state : null;
  if (q.state && !state) return { ok: false, error: "state_invalido" };
  return { ok: true, req: { clientId: q.client_id, client, redirectUri: q.redirect_uri, codeChallenge: q.code_challenge, state } };
}

export type CodePayload = { cid: string; ch: string; ru: string; ci: string; res: string; exp: number };

/** Código de un solo uso: lleva la conexión pendiente ya creada; canjearlo la activa (una sola vez). */
export function issueCode(a: { connectionId: string; req: AuthorizeRequest; origin: string; now?: number }): string {
  const p: CodePayload = { cid: a.connectionId, ch: a.req.codeChallenge, ru: a.req.redirectUri, ci: clientHash(a.req.clientId), res: resourceUrl(a.origin), exp: (a.now ?? Date.now()) + CODE_TTL_MS };
  return sign("code", p);
}

export type RedeemCheck = { ok: true; connectionId: string } | { ok: false; error: "invalid_grant" | "invalid_request" | "invalid_target" };

export function checkRedeem(f: Record<string, string | undefined>, origin: string, now = Date.now()): RedeemCheck {
  if (!f.code || !f.code_verifier || !f.redirect_uri || !f.client_id) return { ok: false, error: "invalid_request" };
  const p = verify<CodePayload>("code", f.code);
  if (!p || typeof p.exp !== "number" || p.exp < now) return { ok: false, error: "invalid_grant" };
  if (p.ci !== clientHash(f.client_id) || p.ru !== f.redirect_uri) return { ok: false, error: "invalid_grant" };
  if (!B64URL.test(f.code_verifier)) return { ok: false, error: "invalid_grant" };
  const got = createHash("sha256").update(f.code_verifier).digest();
  const want = Buffer.from(p.ch, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, error: "invalid_grant" };
  if (f.resource && f.resource !== p.res) return { ok: false, error: "invalid_target" };
  if (p.res !== resourceUrl(origin)) return { ok: false, error: "invalid_target" };
  return { ok: true, connectionId: p.cid };
}
