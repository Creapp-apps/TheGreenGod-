"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getVerifiedSession } from "@/lib/auth/roles";
import { authenticate, clientIp, closeLocalSession } from "@/lib/identity/login";
import { closePanelSession } from "@/lib/mcp/session-guard";
import { createServerClient } from "@/lib/supabase/server";
import { resolveRequestTenant } from "@/lib/tenant/resolve";

const ERROR_CREDENCIALES = "Email o contraseña incorrectos.";
const ERROR_BLOQUEO = "Demasiados intentos. Probá de nuevo en unos minutos.";

export async function signIn(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string; success?: boolean }> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Completá email y contraseña." };

  const supabase = await createServerClient();

  // Si ya hay sesión de ESTA ONG, no se vuelve a loguear. Una sesión de otra ONG (o sin ONG) se cierra
  // y se sigue con el login (§8.5 f).
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    let sameTenant = false;
    try {
      sameTenant = user.app_metadata?.tenant_id === (await resolveRequestTenant()).id;
    } catch {
      console.error("[login] resolveRequestTenant lanzó");
      return { error: ERROR_CREDENCIALES };
    }
    if (sameTenant) redirect("/admin");
    await closeLocalSession(supabase);
  }

  // La IP solo se usa para el throttle: nunca se devuelve ni se loguea.
  let ip = clientIp(await headers());
  if (!ip) {
    // Sin IP válida en producción no se puede limitar por IP: se falla cerrado.
    if (process.env.NODE_ENV === "production") return { error: ERROR_BLOQUEO };
    ip = "0.0.0.0";
  }

  let result: Awaited<ReturnType<typeof authenticate>>;
  try {
    result = await authenticate({ email, password, ip });
  } catch {
    // Sin detalles: el mensaje del error podría incluir datos del usuario.
    console.error("[login] authenticate lanzó");
    return { error: ERROR_CREDENCIALES };
  }
  if (!result.ok) return { error: result.error === "bloqueado" ? ERROR_BLOQUEO : ERROR_CREDENCIALES };

  // No redirigimos acá: el cliente anima la salida de la card y navega a /admin.
  return { success: true };
}

export async function signOut(): Promise<void> {
  // Cerrar sesión corta las conexiones MCP de la persona ANTES de cerrar: no quedan conectadas a ningún asistente.
  // Si la revocación falla, la sesión se cierra igual y el vencimiento por inactividad cubre el resto.
  try {
    const session = await getVerifiedSession();
    if (session) await closePanelSession({ tenantId: session.tenantId, userId: session.id, sessionId: session.sessionId ?? null, reason: "cierre_sesion" });
  } catch {
    console.error("[login] no se pudieron revocar las conexiones MCP al cerrar sesión");
  }
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
