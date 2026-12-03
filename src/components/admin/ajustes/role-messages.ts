const ERRORS: Record<string, string> = {
  email_invalido: "Revisá el email.",
  rol_invalido: "Ese rol no se puede asignar.",
  medico_requiere_ficha: "Para el rol Médico elegí su ficha de la lista de Médicos.",
  ficha_ocupada: "Esa ficha de médico ya está vinculada a otra cuenta.",
  ya_existe: "Ya existe un usuario con ese email.",
  propio_rol: "No podés cambiar ni desactivar tu propia cuenta.",
  ultimo_presidente: "Tiene que quedar al menos un Presidente activo.",
  no_encontrado: "No encontramos al usuario.",
};

export function roleErrorMessage(code?: string): string {
  return (code && ERRORS[code]) || "No pudimos completar la acción. Probá de nuevo.";
}
