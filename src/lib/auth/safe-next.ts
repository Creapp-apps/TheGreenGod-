const DEFAULT_NEXT = "/auth/definir-clave";

/** Evita redirecciones abiertas: solo rutas internas ("/algo"), nunca "//host", "/\\host" ni URLs completas. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return DEFAULT_NEXT;
  // Tabs, saltos de línea, espacios y "\" (que el navegador trata como "/") permiten disfrazar "//host".
  if (/[\u0000-\u0020\\]/.test(next)) return DEFAULT_NEXT;
  // Último control: resuelta contra un origen cualquiera, no puede salir de él.
  try {
    if (new URL(next, "http://origen.local").origin !== "http://origen.local") return DEFAULT_NEXT;
  } catch {
    return DEFAULT_NEXT;
  }
  return next;
}

/** `null` si la contraseña nueva es válida; si no, el código del problema. */
export function validateNewPassword(password: string, confirm: string): "corta" | "no_coincide" | null {
  if (password.length < 10) return "corta";
  if (password !== confirm) return "no_coincide";
  return null;
}
