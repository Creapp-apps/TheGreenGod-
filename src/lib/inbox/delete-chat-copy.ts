// Textos del diálogo "Eliminar chat".
export const DELETE_CHAT_LINES = [
  "Se eliminan la conversación y todos sus mensajes.",
  "El lead, el contacto y el socio (si existen) no se eliminan.",
  "Si la persona vuelve a escribir, arranca una conversación nueva desde cero.",
] as const;

export const PENDING_SIGNING_WARNING =
  "Esta persona tiene un link de firma vigente: si eliminás el chat, el link deja de funcionar y se pierden los datos que ya cargó.";

/** Aviso extra: solo con respuesta `true`; cargando (null), sin link o con error no se muestra. */
export function deleteChatWarning(pendingSigningLink: boolean | null): string | null {
  return pendingSigningLink === true ? PENDING_SIGNING_WARNING : null;
}
