/** Antepone la firma del agente ("Ana: hola"). Sin firma, devuelve el texto tal cual. */
export function withSignature(signer: string | null | undefined, body: string): string {
  const s = (signer ?? "").replace(/[\r\n:]+/g, " ").trim().slice(0, 40);
  return s ? `${s}: ${body}` : body;
}

/** Traduce los errores crudos de Meta a algo que el equipo pueda entender. */
export function friendlySendError(raw: string | undefined): string {
  const e = raw ?? "";
  if (e === "integration_missing") return "Esta ONG todavía no tiene conectado Meta (WhatsApp/Instagram). Conectalo en Ajustes > Integraciones.";
  if (e === "limit_reached") return "Se alcanzó el límite mensual de mensajes de tu plan. Contactá a MiONG para ampliarlo.";
  if (/api access blocked/i.test(e) || /\(#?(200|10)\)/.test(e))
    return "Meta bloqueó el envío: la cuenta todavía no tiene aprobado el permiso de mensajes (instagram_manage_messages). Mientras tanto solo se puede responder desde la app de Instagram.";
  if (/token|OAuthException|expired/i.test(e)) return "Meta rechazó el acceso: el token venció o es inválido. Avisá al administrador.";
  if (/outside.*window|allowed window|\(#10\)|\(#551\)/i.test(e)) return "Pasó la ventana de respuesta de Meta para este contacto.";
  return e || "No se pudo enviar el mensaje.";
}
