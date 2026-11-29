/** true solo si `url` es una URL http(s) válida. Bloquea javascript:, data:, etc. */
export function isSafeHttpUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
