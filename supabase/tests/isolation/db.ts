import { Client } from "pg";

const LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

// Misma regla que scripts/rollback-tenancy-rehearsal.sh: postgresql://usuario[:clave]@HOST:puerto/base, con HOST
// 127.0.0.1, localhost o [::1], en minúsculas y sin nada después del nombre de la base (sin ?host=, sin listas de hosts).
const LOCAL_URL_RE = /^postgresql:\/\/[A-Za-z0-9._-]+(:[A-Za-z0-9._~-]*)?@(127\.0\.0\.1|localhost|\[::1\]):[0-9]{1,5}\/[A-Za-z0-9_]+$/;

/** Override explícito para usar una base no local (por ejemplo, un CI con otra base desechable). */
export const ALLOW_NON_LOCAL_ENV = "TEST_DATABASE_ALLOW_NON_LOCAL";
const ALLOW_NON_LOCAL_VALUE = "yes-i-know";

/**
 * Corta si la URL no es de una base local. Los tests escriben, suspenden ONG y borran filas: nunca deben correr
 * contra el proyecto hospedado. Límite: mira el texto de la URL, no adónde llega la conexión (un túnel SSH en
 * 127.0.0.1 la engaña). Para saltearla a propósito: TEST_DATABASE_ALLOW_NON_LOCAL=yes-i-know.
 */
export function assertLocalTestDbUrl(url: string, env: Record<string, string | undefined> = process.env): void {
  if (env[ALLOW_NON_LOCAL_ENV] === ALLOW_NON_LOCAL_VALUE) return;
  if (!LOCAL_URL_RE.test(url)) {
    throw new Error(
      `TEST_DATABASE_URL es solo local: postgresql://usuario[:clave]@127.0.0.1|localhost|[::1]:puerto/base, sin parámetros. ` +
        `Para usar otra base a propósito: ${ALLOW_NON_LOCAL_ENV}=${ALLOW_NON_LOCAL_VALUE}.`,
    );
  }
}

/** Conexión a la base de pruebas (Supabase local por defecto, o TEST_DATABASE_URL si es local). */
export async function getDb(): Promise<Client> {
  const url = process.env.TEST_DATABASE_URL ?? LOCAL_URL;
  assertLocalTestDbUrl(url);
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(
      `No se pudo conectar a la base de pruebas. ¿Está corriendo Supabase local (pnpm db:start)? ${e instanceof Error ? e.message : ""}`,
    );
  }
  return client;
}
