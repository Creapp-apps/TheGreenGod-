/**
 * Opciones de las cookies de sesión de Supabase, iguales en los tres clientes (servidor, proxy y navegador).
 * Sin dominio explícito a propósito: la cookie queda atada al host exacto (host-only), así la sesión de una ONG
 * nunca viaja al subdominio de otra ONG ni al host de plataforma. SameSite=Lax: no se manda en POST de otros sitios.
 * `httpOnly` no se fija a propósito: el cliente del navegador de @supabase/ssr (client.ts) tiene que leer la cookie.
 * Vive en un archivo propio (sin `next/headers`) para que el cliente del navegador la pueda importar;
 * server.ts la reexporta.
 */
export const SESSION_COOKIE_OPTIONS = {
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;
