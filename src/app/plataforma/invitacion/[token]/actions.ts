"use server";

import { notFound } from "next/navigation";
import { setPasswordWithToken, type SetPasswordState } from "@/lib/identity/set-password";
import { isPlatformRequest } from "@/lib/platform/auth";

/**
 * Contraseña del superadmin con su enlace de invitación o de recuperación. Solo existe en el host de plataforma:
 * en cualquier otro host responde 404 (el proxy ya no sirve /plataforma/* fuera de ese host; esto es la segunda
 * barrera). consumeToken además exige que el token sea de `_platform`: un enlace de una ONG acá no sirve ni se gasta.
 * Cambiar la contraseña no toca los factores TOTP ni pide enrolar de nuevo, y cierra las sesiones abiertas; la
 * sesión nueva igual necesita el código (aal2) para entrar al panel. Quien todavía no tiene factor lo registra
 * apenas ingresa (/plataforma/mfa), en la misma sesión.
 */
export async function setPlatformPassword(token: string, _prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  if (!(await isPlatformRequest())) notFound();
  return setPasswordWithToken(token, formData, "plataforma/invitacion");
}
