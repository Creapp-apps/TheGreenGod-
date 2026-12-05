const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_LEN = 254;

/** Recorta y pasa a minúsculas. `null` si el formato no es válido o supera 254 caracteres. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length > MAX_LEN || !EMAIL.test(email)) return null;
  return email;
}
