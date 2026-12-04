"use server";

import { setPasswordWithToken, type SetPasswordState } from "@/lib/identity/set-password";

export type { SetPasswordState };

/**
 * Fija la contraseña con un enlace de invitación o de recuperación de una ONG. El token llega atado con bind() desde
 * la página (viene de la URL) y se manda en el POST de la action; nunca se loguea. Solo sirve en el host de la ONG
 * del token (consumeToken lo compara con getTenant()); un token de superadmin acá responde "no válido".
 */
export async function setPassword(token: string, _prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  return setPasswordWithToken(token, formData, "invitacion");
}
