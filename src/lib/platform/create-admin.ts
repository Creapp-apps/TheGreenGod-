// Alta de un superadmin en el tenant `_platform` (spec §7.4). La usa scripts/create-platform-admin.ts.
// Sin "server-only" ni alias `@/`: corre también fuera de Next (tsx). Recibe el cliente admin (service_role).
//
// No reutiliza createTenantUser (users.ts): esa función fija un perfil con rol de ONG y manda el mail con el
// nombre de la ONG. El superadmin no tiene perfil (0037): su permiso es la fila en platform_admins.
import { randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAlias, isAlias } from "../identity/alias";
import { normalizeEmail } from "../identity/email";
import { newToken, tokenExpiry } from "../identity/tokens";
import { PLATFORM_TENANT_ID } from "../tenant/constants";
import { normalizeHost } from "../tenant/host";

export const PLATFORM_ROLES = ["owner", "support", "readonly"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export type CreatePlatformAdminResult =
  | { ok: true; userId: string; inviteLink: string }
  | { ok: false; error: "email_invalido" | "rol_invalido" | "ya_existe" | "error" };

export async function createPlatformAdmin(
  db: SupabaseClient,
  input: { email: string; role: string; baseUrl: string },
): Promise<CreatePlatformAdminResult> {
  if (!(PLATFORM_ROLES as readonly string[]).includes(input.role)) return { ok: false, error: "rol_invalido" };
  const email = normalizeEmail(input.email);
  if (!email || isAlias(email) || email.endsWith(".invalid")) return { ok: false, error: "email_invalido" };
  const P = PLATFORM_TENANT_ID;

  const { data: existing } = await db
    .from("tenant_users")
    .select("auth_user_id")
    .eq("tenant_id", P)
    .eq("login_email", email)
    .maybeSingle();
  if (existing) return { ok: false, error: "ya_existe" };

  const alias = buildAlias(P, randomUUID());
  const { data, error } = await db.auth.admin.createUser({
    email: alias,
    // Contraseña aleatoria que nadie conoce: la persona elige la suya con el enlace de invitación.
    password: randomBytes(32).toString("base64url"),
    email_confirm: true,
    app_metadata: { tenant_id: P },
  });
  if (error || !data?.user) {
    console.error("[platform-admin] no se pudo crear el usuario de Auth", { message: error?.message });
    return { ok: false, error: "error" };
  }
  const userId = data.user.id;
  // Borrar el usuario de Auth arrastra en cascada tenant_users, platform_admins y password_resets.
  const rollback = async (step: string, code?: string): Promise<CreatePlatformAdminResult> => {
    console.error("[platform-admin] falló el alta", { step, code });
    const { error: de } = await db.auth.admin.deleteUser(userId);
    if (de) console.error("[platform-admin] no se pudo borrar el usuario de Auth", { message: de.message });
    return { ok: false, error: "error" };
  };

  const tu = await db.from("tenant_users").insert({ auth_user_id: userId, tenant_id: P, login_email: email, alias_email: alias });
  if (tu.error) return rollback("tenant_users", tu.error.code);

  const pa = await db.from("platform_admins").insert({ auth_user_id: userId, role: input.role });
  if (pa.error) return rollback("platform_admins", pa.error.code);

  const { token, hash } = newToken();
  const inv = await db.from("password_resets").insert({
    tenant_id: P,
    auth_user_id: userId,
    kind: "invite",
    token_hash: hash,
    expires_at: tokenExpiry("invite").toISOString(),
  });
  if (inv.error) return rollback("password_resets", inv.error.code);

  // Se abre en el host de plataforma, bajo /plataforma: ahí consumeToken acepta tokens de `_platform` (y solo esos).
  return { ok: true, userId, inviteLink: `${input.baseUrl.replace(/\/+$/, "")}/plataforma/invitacion/${token}` };
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Corta si la URL de Supabase no es local (mismo criterio que scripts/rollback-tenancy-rehearsal.sh: host
 * 127.0.0.1, localhost o [::1]). Con `yesHosted` se permite a propósito (alta del primer superadmin en producción).
 */
export function assertLocalSupabaseUrl(url: string, yesHosted: boolean): void {
  if (yesHosted) return;
  let host: string | null = null;
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") host = u.hostname;
  } catch {
    host = null;
  }
  if (!host || !LOCAL_HOSTS.has(host)) {
    throw new Error(
      "Me niego: la URL de Supabase no es local (127.0.0.1, localhost o [::1]). Para usar el proyecto hospedado a propósito, agregá --yes-hosted.",
    );
  }
}

/**
 * Base del enlace de invitación del superadmin: el host de plataforma (PLATFORM_HOST), nunca SITE_URL ni el host de
 * una ONG. Con `yesHosted` (proyecto hospedado): `https://<PLATFORM_HOST>`, y PLATFORM_HOST es obligatorio y no puede
 * ser local. Local: `http://<PLATFORM_HOST o app.localhost>:3000` (next dev).
 */
export function inviteBaseUrl(platformHost: string | undefined, yesHosted: boolean): string {
  const host = normalizeHost(platformHost);
  if (!yesHosted) return `http://${host ?? "app.localhost"}:3000`;
  if (!host || host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("Con --yes-hosted hace falta PLATFORM_HOST (el host público del panel de plataforma, p. ej. app.miong.com.ar).");
  }
  return `https://${host}`;
}

/**
 * Confirmación del destino hospedado: devuelve el host de la URL y exige que `--target-host <host>` sea igual.
 * Lanza (es-AR) con el host impreso para que se pueda tipear. Solo para escrituras contra el hospedado.
 */
export function confirmHost(args: readonly string[], supabaseUrl: string): string {
  let host: string;
  try {
    host = new URL(supabaseUrl).host;
  } catch {
    throw new Error("La URL de Supabase no es válida.");
  }
  const i = args.indexOf("--target-host");
  const typed = i >= 0 ? args[i + 1] : undefined;
  if (!typed || typed.startsWith("--")) {
    throw new Error(`Destino hospedado: ${host}. Confirmá con --target-host ${host}.`);
  }
  if (typed.trim().toLowerCase() !== host.toLowerCase()) {
    throw new Error(`El host tipeado no coincide con el destino (${host}). No se escribió nada.`);
  }
  return host;
}

/** Argumentos de scripts/create-platform-admin.ts: `<email> <rol> [--yes-hosted] [--target-host <host>]`. Pura (se prueba aparte). */
export function parseAdminArgs(args: readonly string[]): { email?: string; role?: string; yesHosted: boolean } {
  const targetIdx = args.indexOf("--target-host");
  const [email, role] = args.filter((a, i) => !a.startsWith("--") && !(targetIdx >= 0 && i === targetIdx + 1));
  return { email, role, yesHosted: args.includes("--yes-hosted") };
}
