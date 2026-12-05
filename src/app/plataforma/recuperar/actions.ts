"use server";

import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import type { ResetRequestState } from "@/app/recuperar/actions";
import { RESET_SENT_MESSAGE } from "@/app/recuperar/messages";
import { clientIp } from "@/lib/identity/login";
import { platformLinkBase, requestReset } from "@/lib/identity/reset";
import { isPlatformRequest } from "@/lib/platform/auth";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";

/**
 * Recuperar la contraseña del superadmin. Solo en el host de plataforma (en otro host: 404). Mismas reglas que
 * /recuperar: respuesta única exista o no el email, throttle por (`_platform`, email, IP), relleno de tiempo, y el
 * trabajo real en after(). La cuenta se busca solo en `_platform` y el enlace se arma con PLATFORM_HOST
 * (https://<PLATFORM_HOST>/plataforma/invitacion/<token>), nunca con un dato del pedido.
 */
export async function requestPlatformPasswordReset(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  if (!(await isPlatformRequest())) notFound();

  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Escribí tu email." };

  // La IP solo se usa para el throttle: nunca se devuelve ni se loguea.
  let ip = clientIp(await headers());
  if (!ip) {
    if (process.env.NODE_ENV === "production") return { message: RESET_SENT_MESSAGE };
    ip = "0.0.0.0";
  }

  const base = platformLinkBase();
  const resolvedIp = ip;
  after(async () => {
    try {
      await requestReset(PLATFORM_TENANT_ID, email, resolvedIp, base);
    } catch {
      console.error("[plataforma/recuperar] requestReset lanzó");
    }
  });
  return { message: RESET_SENT_MESSAGE };
}
