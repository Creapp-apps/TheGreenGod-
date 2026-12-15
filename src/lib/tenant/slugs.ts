// Slugs de ONG (spec §8.4): minúsculas, [a-z0-9-], 3–40, sin guiones consecutivos y fuera de la lista reservada.
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

// Reservados: lista de §8.4 + cada segmento de primer nivel de src/app + `consola`.
export const RESERVED_SLUGS: readonly string[] = [
  "admin", "api", "app", "www", "login", "plataforma", "_next", "static", "public", "assets",
  "auth", "webhooks", "cron", "status", "soporte", "miong",
  // Rutas de la plataforma (src/app)
  "recuperar", "invitacion", "acceso-denegado", "ui-mobile", "portal", "paciente",
  "consola",
  // Rutas públicas (src/app/(public))
  "asociarme", "catalogo", "contacto", "eliminar-datos", "guias", "privacidad", "terminos", "turnos", "landing",
  // Infraestructura
  "mail", "smtp", "ftp", "ns1", "ns2", "cdn", "docs", "blog", "help", "support", "dev", "staging", "test", "billing",
];

export function isValidSlug(slug: string): boolean {
  return SLUG.test(slug) && !slug.includes("--") && !RESERVED_SLUGS.includes(slug);
}
