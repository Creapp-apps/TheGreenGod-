"use server";

import { PASSWORD_MIN } from "@/lib/auth/password-rules";
import { consumeToken, type ConsumeResult } from "@/lib/identity/reset";

/**
 * `expired`: el enlace ya no sirve (usado, inexistente, vencido, o gastado en un intento que falló); la página
 * ofrece pedir uno nuevo.
 */
export type SetPasswordState = { ok?: true; error?: string; expired?: boolean } | undefined;

type ConsumeError = Extract<ConsumeResult, { ok: false }>["error"];

const ERRORS: Record<ConsumeError, string> = {
  invalido: "El enlace no es válido o ya se usó. Pedí uno nuevo.",
  vencido: "El enlace venció. Pedí uno nuevo.",
  password_corta: `La contraseña tiene que tener al menos ${PASSWORD_MIN} caracteres.`,
  password_larga: "La contraseña puede tener hasta 72 caracteres.",
  error: "No pudimos guardar tu contraseña. Pedí un enlace nuevo.",
};

/**
 * Fija la contraseña con un enlace de invitación o de recuperación. El token llega atado con bind() desde la
 * página (viene de la URL) y se manda en el POST de la action; nunca se loguea.
 */
export async function setPassword(token: string, _prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (!password || !confirm) return { error: "Completá la contraseña en los dos campos." };
  if (password !== confirm) return { error: "Las contraseñas no coinciden." };

  let result: ConsumeResult;
  try {
    result = await consumeToken(token, password);
  } catch {
    console.error("[invitacion] consumeToken lanzó");
    return { error: ERRORS.error, expired: true };
  }
  if (result.ok) return { ok: true };
  return { error: ERRORS[result.error], expired: !result.error.startsWith("password_") };
}
