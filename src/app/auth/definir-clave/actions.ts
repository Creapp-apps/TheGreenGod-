"use server";

import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { validateNewPassword } from "@/lib/auth/safe-next";
import { getSessionProfile } from "@/lib/auth/roles";
import { ROLE_HOME } from "@/lib/auth/permissions";

export async function definirClave(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string }> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const problem = validateNewPassword(password, confirm);
  if (problem === "corta") return { error: "La contraseña tiene que tener al menos 10 caracteres." };
  if (problem === "no_coincide") return { error: "Las contraseñas no coinciden." };

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "El enlace venció. Pedile al Presidente que te invite de nuevo." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: "No pudimos guardar la contraseña. Probá con otra." };

  const profile = await getSessionProfile();
  redirect(profile ? ROLE_HOME[profile.role] : "/admin");
}
