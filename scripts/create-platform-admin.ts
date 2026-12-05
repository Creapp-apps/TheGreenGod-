// Alta de un superadmin del panel de plataforma (tenant `_platform`, spec §7.4).
//
// Uso:
//   pnpm exec tsx scripts/create-platform-admin.ts <email> <owner|support|readonly> [--yes-hosted --target-host <host>]
//
// Credenciales: SUPABASE_URL (o NEXT_PUBLIC_SUPABASE_URL) y SUPABASE_SERVICE_ROLE_KEY del entorno. Si no están,
// se toman del Supabase local (`supabase status -o env`). No lee .env.local (apunta al proyecto hospedado).
// Se niega a correr contra una URL que no sea local (127.0.0.1, localhost o [::1]) salvo con --yes-hosted, que además exige
// --target-host <host> igual al host destino que el script imprime.
// El enlace de invitación usa PLATFORM_HOST: https://<PLATFORM_HOST>/plataforma/invitacion/<token> con --yes-hosted
// (obligatorio); local, http://<PLATFORM_HOST o app.localhost>:3000/plataforma/invitacion/<token>.
//
// Qué crea: usuario de Auth con alias en `_platform` (app_metadata.tenant_id = _platform, sin perfil: 0037), su fila
// en tenant_users, su fila en platform_admins y una invitación (24 h). Imprime el enlace /plataforma/invitacion/<token>.
// El enlace solo sirve en el host de plataforma (consumeToken exige que la ONG del token sea la del pedido).
// En la misma sesión: abrir el enlace, elegir la contraseña, entrar por /plataforma/login y registrar el TOTP.
// El enlace es un secreto de un solo uso: no pegarlo en chats ni tickets.
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { assertLocalSupabaseUrl, confirmHost, createPlatformAdmin, inviteBaseUrl } from "../src/lib/platform/create-admin";

function localStatus(): Record<string, string> {
  try {
    const out = execSync("pnpm exec supabase status -o env 2>/dev/null", { encoding: "utf8" });
    return Object.fromEntries(
      out
        .split("\n")
        .map((l) => l.match(/^(\w+)="?(.*?)"?$/))
        .filter((m): m is RegExpMatchArray => m !== null)
        .map((m) => [m[1], m[2]]),
    );
  } catch {
    return {};
  }
}

async function main() {
  const args = process.argv.slice(2);
  const yesHosted = args.includes("--yes-hosted");
  const targetIdx = args.indexOf("--target-host");
  const [email, role] = args.filter((a, i) => !a.startsWith("--") && i !== targetIdx + 1);
  if (!email || !role) {
    console.error("Uso: pnpm exec tsx scripts/create-platform-admin.ts <email> <owner|support|readonly> [--yes-hosted --target-host <host>]");
    process.exit(2);
  }

  let url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const st = localStatus();
    url ??= st.API_URL;
    key ??= st.SERVICE_ROLE_KEY;
  }
  if (!url || !key) {
    console.error("Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (o un Supabase local corriendo: pnpm db:start).");
    process.exit(2);
  }
  let baseUrl: string;
  try {
    assertLocalSupabaseUrl(url, yesHosted);
    if (yesHosted) confirmHost(args, url);
    baseUrl = inviteBaseUrl(process.env.PLATFORM_HOST, yesHosted);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await createPlatformAdmin(db, { email, role, baseUrl });
  if (!r.ok) {
    const msg: Record<typeof r.error, string> = {
      email_invalido: "El email no es válido.",
      rol_invalido: "El rol tiene que ser owner, support o readonly.",
      ya_existe: "Ese email ya es superadmin.",
      error: "No se pudo crear el superadmin (se deshizo lo que se había creado).",
    };
    console.error(msg[r.error]);
    process.exit(1);
  }
  console.log(`Superadmin creado (${role}). Enlace de invitación (vence en 24 h, un solo uso):`);
  console.log(r.inviteLink);
}

main().catch((e) => {
  console.error("Error inesperado:", (e as Error).message);
  process.exit(1);
});
