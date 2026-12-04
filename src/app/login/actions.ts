"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authenticate, ipFromForwardedFor } from "@/lib/identity/login";
import { createServerClient } from "@/lib/supabase/server";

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

  // Si ya hay sesión, no se vuelve a loguear.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect("/admin");

  // La IP solo se usa para el throttle: nunca se devuelve ni se loguea.
  let ip = ipFromForwardedFor((await headers()).get("x-forwarded-for"));
  if (!ip) {
    // Sin IP en producción no se puede limitar por IP: se falla cerrado.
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
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
