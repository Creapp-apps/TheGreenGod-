import "server-only";
import { PASSWORD_MIN } from "@/lib/auth/password-rules";
import { consumeToken, type ConsumeResult } from "./reset";

/**
 * Estado del formulario "Elegí tu contraseña" (invitación o recuperación), en el host de una ONG o en el de plataforma.
 * `expired`: el enlace ya no sirve (usado, inexistente, vencido, de otro host, o gastado en un intento que falló);
 * la página ofrece pedir uno nuevo.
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
 * Fija la contraseña con un enlace de un solo uso. consumeToken exige que el token sea de la ONG del pedido (o de
 * `_platform` en el host de plataforma). El token nunca se loguea.
 */
export async function setPasswordWithToken(token: string, formData: FormData, logTag: string): Promise<SetPasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (!password || !confirm) return { error: "Completá la contraseña en los dos campos." };
  if (password !== confirm) return { error: "Las contraseñas no coinciden." };

  let result: ConsumeResult;
  try {
    result = await consumeToken(token, password);
  } catch {
    console.error(`[${logTag}] consumeToken lanzó`);
    return { error: ERRORS.error, expired: true };
  }
  if (result.ok) return { ok: true };
  return { error: ERRORS[result.error], expired: !result.error.startsWith("password_") };
}
