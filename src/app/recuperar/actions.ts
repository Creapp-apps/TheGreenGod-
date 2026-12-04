"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { clientIp } from "@/lib/identity/login";
import { requestReset } from "@/lib/identity/reset";
import { resolveRequestTenant } from "@/lib/tenant/resolve";
import { RESET_SENT_MESSAGE } from "./messages";

export type ResetRequestState = { message?: string; error?: string } | undefined;

/**
 * Pedido de recuperación de contraseña. La respuesta es siempre la misma, exista o no el email.
 * La ONG la decide el servidor (nunca el formulario). El trabajo real (buscar al usuario, crear el enlace y
 * mandar el mail) corre con after(), cuando la respuesta ya salió: así el tiempo de respuesta tampoco
 * delata si la cuenta existe.
 */
export async function requestPasswordReset(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Escribí tu email." };

  let tenantId: string;
  try {
    tenantId = (await resolveRequestTenant()).id;
  } catch {
    console.error("[recuperar] resolveRequestTenant lanzó");
    return { error: "No pudimos procesar el pedido. Probá de nuevo en unos minutos." };
  }

  // La IP solo se usa para el throttle: nunca se devuelve ni se loguea.
  let ip = clientIp(await headers());
  if (!ip) {
    // Sin IP válida en producción no se puede limitar por IP: no se manda nada, pero se responde igual.
    if (process.env.NODE_ENV === "production") return { message: RESET_SENT_MESSAGE };
    ip = "0.0.0.0";
  }

  const resolvedIp = ip;
  after(async () => {
    try {
      await requestReset(tenantId, email, resolvedIp);
    } catch {
      // Sin detalles: el mensaje del error podría incluir el email.
      console.error("[recuperar] requestReset lanzó");
    }
  });
  return { message: RESET_SENT_MESSAGE };
}
