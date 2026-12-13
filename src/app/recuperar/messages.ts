import { SPAM_HINT } from "@/lib/mail/spam-hint";

/** Respuesta única del pedido de recuperación: es la misma exista o no el email. */
export const RESET_SENT_MESSAGE = `Si el email existe, te mandamos un enlace para restablecer tu contraseña. ${SPAM_HINT}`;
