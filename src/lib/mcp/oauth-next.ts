// Vuelta al pedido de autorización después de iniciar sesión. Solo vale esa ruta propia: nada de destinos externos.
const BASE = "/admin/mcp/autorizar";

export function safeNext(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2000) return null;
  if (!(v === BASE || v.startsWith(`${BASE}?`))) return null;
  if (/[\\\s\u0000-\u001f]/.test(v)) return null;
  return v;
}
export const isAuthorizePath = (path: string) => path === BASE;
