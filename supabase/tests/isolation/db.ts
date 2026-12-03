import { Client } from "pg";

const LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

/** Conexión a la base de pruebas (Supabase local por defecto, o TEST_DATABASE_URL). */
export async function getDb(): Promise<Client> {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL ?? LOCAL_URL });
  try {
    await client.connect();
  } catch (e) {
    throw new Error(
      `No se pudo conectar a la base de pruebas. ¿Está corriendo Supabase local (pnpm db:start)? ${e instanceof Error ? e.message : ""}`,
    );
  }
  return client;
}
