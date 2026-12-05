/** Mensajes es-AR de Ajustes → Integraciones. Nunca incluyen valores guardados ni datos de otra ONG. */
export const SECRET_LABEL = { appSecret: "App Secret", verifyToken: "token de verificación", graphToken: "token de acceso" } as const;
export type SecretField = keyof typeof SECRET_LABEL;

export const secretInvalid = (f: SecretField) =>
  `El ${SECRET_LABEL[f]} no es válido: tiene que tener entre 8 y 512 caracteres y no puede llevar espacios.`;

export const IDENTIFIER_LABEL = {
  phoneNumberId: "ID del número de WhatsApp",
  igUserId: "ID de la cuenta de Instagram",
  pageId: "ID de la página de Facebook",
  wabaId: "ID de la cuenta de WhatsApp Business",
} as const;
export type IdentifierField = keyof typeof IDENTIFIER_LABEL;

export const identifierInvalid = (f: IdentifierField) => `El ${IDENTIFIER_LABEL[f]} tiene que ser solo números (entre 5 y 25 dígitos).`;
export const CHAT_NUMBER_INVALID = "El número de WhatsApp para el chat tiene que llevar entre 8 y 15 dígitos, con código de país. Ejemplo: 5491155551234.";
export const DUPLICATE_IDENTIFIER = "No pudimos guardar ese identificador. Revisalo; si es el correcto, escribinos para ayudarte.";
export const SAVE_FAILED = "No pudimos guardar. Probá de nuevo.";
export const DISCONNECT_FAILED = "No pudimos desconectar. Probá de nuevo.";
export const ROTATE_FAILED = "No pudimos generar la clave nueva. Probá de nuevo.";
export const ROTATE_NEEDS_INTEGRATION = "Primero guardá las credenciales de Meta; después podés generar una clave nueva.";
export const INVALID_INPUT = "Revisá los datos: hay campos que no son válidos.";
export const ID_NO_PERTENECE = (f: keyof typeof IDENTIFIER_LABEL) =>
  `El ${IDENTIFIER_LABEL[f]} no pertenece a la cuenta de Meta de tu token de acceso. Revisá que sea el correcto; si lo es, escribinos para ayudarte.`;
export const TOKEN_INVALIDO = "Meta rechazó el token de acceso (venció o no tiene permisos). Generá uno nuevo y probá de nuevo.";
export const META_NO_DISPONIBLE = "No pudimos comunicarnos con Meta para verificar los datos. Reintentá en unos minutos.";
export const TOKEN_REQUERIDO = "Para guardar identificadores de Meta cargá también el token de acceso: lo usamos para comprobar que son de tu cuenta.";
export const PAGINA_REQUERIDA = "Para guardar el ID de la cuenta de Instagram cargá también el ID de la página de Facebook: lo usamos para comprobar que es de tu cuenta.";
export const WABA_REQUERIDA = "Para guardar el ID del número de WhatsApp cargá también el ID de la cuenta de WhatsApp Business: lo usamos para comprobar que es de tu cuenta.";
