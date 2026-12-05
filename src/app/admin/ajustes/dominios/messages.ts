const ERRORS: Record<string, string> = {
  invalido: "Ese dominio no es válido. Escribí solo el nombre, por ejemplo ong.org o www.ong.org (sin https://, sin barra, sin puerto, y que no sea un subdominio de MiONG).",
  ya_existe: "Ese dominio no está disponible. Si es tuyo y ya lo cargaste, buscalo en la lista.",
  proveedor: "No pudimos hablar con el servicio de dominios. Probá de nuevo en unos minutos.",
  configuracion: "El servicio de dominios no está configurado. Avisá al soporte de MiONG.",
  pendiente: "Todavía no vemos el registro TXT en tu DNS. Puede tardar un rato en llegar: probá de nuevo más tarde.",
  espera: "Ya verificamos hace un momento. Esperá un minuto y probá de nuevo.",
  no_encontrado: "No encontramos ese dominio.",
  no_verificado: "Primero tiene que estar verificado.",
  es_primario: "Es tu dominio principal. Elegí otro como principal antes de quitarlo.",
  error: "No pudimos completar la acción. Probá de nuevo.",
};

export function domainErrorMessage(code?: string): string {
  return (code && ERRORS[code]) || ERRORS.error;
}

export const STATUS_LABEL: Record<string, string> = {
  pending: "Pendiente de verificación",
  verified: "Verificado",
  misconfigured: "Mal configurado",
  error: "Error al verificar",
};
