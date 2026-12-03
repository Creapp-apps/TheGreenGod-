export const PASSWORD_MIN = 10;
const PASSWORD_MAX = 72; // límite de bcrypt: más largo se trunca en silencio

export function validatePassword(pw: string): "corta" | "larga" | null {
  if (pw.length < PASSWORD_MIN) return "corta";
  if (pw.length > PASSWORD_MAX) return "larga";
  return null;
}

// Sin caracteres ambiguos (0/O, 1/l/I) para que se pueda dictar o copiar sin errores.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Contraseña aleatoria de 14 caracteres con el generador criptográfico del navegador o de Node. */
export function generatePassword(length = 14): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  // Se descartan los bytes que sesgarían la distribución (módulo del tamaño del alfabeto).
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  for (const b of bytes) if (b < limit) out += ALPHABET[b % ALPHABET.length];
  return out.length === length ? out : generatePassword(length);
}
