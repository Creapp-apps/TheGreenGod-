"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authenticate, clientIp, closeLocalSession } from "@/lib/identity/login";
import { createServerClient } from "@/lib/supabase/server";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";

// Mismos mensajes genéricos que /login: no dicen si el email existe ni si es superadmin.
const ERROR_CREDENCIALES = "Email o contraseña incorrectos.";
const ERROR_BLOQUEO = "Demasiados intentos. Probá de nuevo en unos minutos.";

/**
 * Login del panel de plataforma: el mismo authenticate() que /login (throttle, relleno de tiempo, alias), contra el
 * tenant `_platform`. Después de la contraseña la sesión queda en aal1: el panel exige MFA (/plataforma/mfa).
 */
export async function platformSignIn(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string }> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Completá email y contraseña." };

  const supabase = await createServerClient();

  // Ya hay sesión de plataforma: no se vuelve a loguear (el panel decide si falta MFA).
  // Una sesión de una ONG se cierra y se sigue con el login.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    if (user.app_metadata?.tenant_id === PLATFORM_TENANT_ID) redirect("/plataforma");
    await closeLocalSession(supabase);
  }

  // La IP solo se usa para el throttle: nunca se devuelve ni se loguea.
  let ip = clientIp(await headers());
  if (!ip) {
    if (process.env.NODE_ENV === "production") return { error: ERROR_BLOQUEO };
    ip = "0.0.0.0";
  }

  let result: Awaited<ReturnType<typeof authenticate>>;
  try {
    result = await authenticate({ email, password, ip, tenantId: PLATFORM_TENANT_ID });
  } catch {
    console.error("[plataforma] authenticate lanzó");
    return { error: ERROR_CREDENCIALES };
  }
  if (!result.ok) return { error: result.error === "bloqueado" ? ERROR_BLOQUEO : ERROR_CREDENCIALES };

  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  redirect(data?.currentLevel === "aal2" ? "/plataforma" : "/plataforma/mfa");
}

export async function platformSignOut(): Promise<void> {
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  redirect("/plataforma/login");
}
