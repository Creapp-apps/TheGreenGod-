const DEFAULT_NEXT = "/auth/definir-clave";

/** Evita redirecciones abiertas: solo rutas internas ("/algo"), nunca "//host", "/\\host" ni URLs completas. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return DEFAULT_NEXT;
  return next;
}

/** `null` si la contraseña nueva es válida; si no, el código del problema. */
export function validateNewPassword(password: string, confirm: string): "corta" | "no_coincide" | null {
  if (password.length < 10) return "corta";
  if (password !== confirm) return "no_coincide";
  return null;
}
