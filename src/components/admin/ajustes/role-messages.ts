const ERRORS: Record<string, string> = {
  email_invalido: "Revisá el email.",
  rol_invalido: "Ese rol no se puede asignar.",
  medico_requiere_nombre: "Para el rol Médico la cuenta necesita nombre y apellido: es el que se muestra en la agenda.",
  password_corta: "La contraseña tiene que tener al menos 10 caracteres.",
  password_larga: "La contraseña es demasiado larga (máximo 72 caracteres).",
  tiene_historial: "Este usuario tiene actividad en el sistema y no se puede eliminar. Desactivalo para quitarle el acceso.",
  cupo_staff: "Llegaste al cupo de usuarios de tu plan. Pedí una ampliación a MiONG.",
  ya_existe: "Ya existe un usuario con ese email.",
  propio_rol: "No podés cambiar ni desactivar tu propia cuenta.",
  ultimo_presidente: "Tiene que quedar al menos un Presidente activo.",
  no_encontrado: "No encontramos al usuario.",
  invitacion_pendiente: "Esta persona todavía tiene la invitación pendiente: la contraseña la elige ella desde el enlace.",
};

export function roleErrorMessage(code?: string): string {
  return (code && ERRORS[code]) || "No pudimos completar la acción. Probá de nuevo.";
}
