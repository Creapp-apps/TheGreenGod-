"use server";

import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { hashToken, PORTAL_COOKIE, PORTAL_NAME_COOKIE, type PortalMode } from "@/lib/portal/gate";
import { isValidLinkCode, normalizeLinkCode } from "@/lib/reprocann/link-code";
import { checkName } from "@/lib/portal/names";
import { claimAccess, getPortalState, type PortalState } from "@/lib/portal/store";
import { tenantHeaderSecret } from "@/lib/tenant/signed-header";
import { getOngTenant } from "@/lib/tenant/current";

// Server Actions del portal de ingreso (públicas, sin sesión). La ONG sale SOLO del header firmado por el proxy
// (getOngTenant); nada del formulario la decide. El servidor revalida todo: el cliente solo previsualiza.

export type PortalClaimInput = { first: string; last: string; linkCode: string; human: boolean; trap: string; elapsedMs: number };
export type PortalClaimResult =
  | { ok: true; seq: number }
  | { ok: false; error: "invalido" | "codigo" | "codigo_usado" | "humano" | "cerrado" | "pausado" | "completo" | "limite" | "error"; message?: string };

const MIN_FILL_MS = 1500;
const COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

/** Hash de la IP con la ONG y un pepper del servidor: no se guarda la IP, solo sirve para limitar abuso. */
async function ipHash(tenantId: string): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "";
  // Sin IP no hay límite posible: un hash al azar no choca con nadie.
  if (!ip) return randomBytes(32).toString("hex");
  return createHash("sha256").update(`${tenantId}|${ip}|${tenantHeaderSecret()}`).digest("hex");
}

/** Hash del código de vinculación con la ONG y el pepper del servidor: el código no se guarda. */
function codeHash(tenantId: string, code: string): string {
  return createHash("sha256").update(`${tenantId}|code|${code}|${tenantHeaderSecret()}`).digest("hex");
}

export async function claimPortalAccess(input: PortalClaimInput): Promise<PortalClaimResult> {
  const tenant = await getOngTenant();
  const name = checkName(String(input?.first ?? ""), String(input?.last ?? ""));
  if (!name.ok) return { ok: false, error: "invalido", message: name.message };
  const code = normalizeLinkCode(String(input?.linkCode ?? ""));
  if (!isValidLinkCode(code)) return { ok: false, error: "codigo", message: "Revisá tu código de vinculación: son 13 letras y números." };
  // Humano: casilla marcada, campo trampa vacío y un mínimo de tiempo llenando el formulario.
  if (input.human !== true || (typeof input.trap === "string" && input.trap !== "") || !(Number(input.elapsedMs) >= MIN_FILL_MS)) {
    return { ok: false, error: "humano" };
  }

  const jar = await cookies();
  const existing = jar.get(PORTAL_COOKIE)?.value;
  const token = existing && /^[A-Za-z0-9_-]{43}$/.test(existing) ? existing : randomBytes(32).toString("base64url");

  let res;
  try {
    res = await claimAccess(tenant.id, { first: name.first, last: name.last, tokenHash: hashToken(token), ipHash: await ipHash(tenant.id), codeHash: codeHash(tenant.id, code), codeLast4: code.slice(-4) });
  } catch {
    console.error("[portal] falló claim_access");
    return { ok: false, error: "error" };
  }
  if (res.result !== "ok") {
    if (res.result === "paused") return { ok: false, error: "pausado" };
    if (res.result === "full") return { ok: false, error: "completo" };
    if (res.result === "ip_limit") return { ok: false, error: "limite" };
    if (res.result === "code_used") return { ok: false, error: "codigo_usado" };
    return { ok: false, error: "cerrado" };
  }

  const secure = process.env.NODE_ENV === "production";
  jar.set(PORTAL_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: COOKIE_MAX_AGE });
  // Nombre para pre-llenar /asociarme: lo lee el navegador una vez y la borra.
  jar.set(PORTAL_NAME_COOKIE, encodeURIComponent(`${name.first}|${name.last}`), { httpOnly: false, secure, sameSite: "lax", path: "/", maxAge: 60 * 30 });
  return { ok: true, seq: res.seq };
}

export type PortalPoll = { mode: PortalMode; capacity: number; taken: number[] } | null;

/** Consulta corta (cada pocos segundos) para que los orbes se apaguen en vivo. Solo números, nunca nombres. */
export async function pollPortal(): Promise<PortalPoll> {
  try {
    const tenant = await getOngTenant();
    const s: PortalState = await getPortalState(tenant.id);
    return s;
  } catch {
    return null;
  }
}
