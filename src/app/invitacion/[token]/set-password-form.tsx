"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { AUTH_LINK } from "@/components/auth/auth-card";
import { Button, TextInput } from "@/components/mobile";
import { PASSWORD_MIN } from "@/lib/auth/password-rules";
import type { SetPasswordState } from "@/lib/identity/set-password";

/** Formulario de contraseña nueva. Lo usan /invitacion/[token] (ONG) y /plataforma/invitacion/[token] (superadmin). */
export function SetPasswordForm({
  action: submit,
  loginHref = "/login",
  recoverHref = "/recuperar",
  successText = "Listo, guardamos tu contraseña. Ya podés ingresar con tu email.",
}: {
  action: (prev: SetPasswordState, formData: FormData) => Promise<SetPasswordState>;
  loginHref?: string;
  recoverHref?: string;
  successText?: string;
}) {
  const [state, action, pending] = useActionState(submit, undefined);

  if (state?.ok) {
    return (
      <div className="grid gap-4">
        <p role="status" className="rounded-xl border border-pub-line bg-pub-mist px-4 py-3 text-sm text-pub-ink">
          {successText}
        </p>
        <Link href={loginHref} className="flex min-h-[51px] w-full items-center justify-center rounded-full bg-m-primary px-8 py-4 text-base font-semibold text-white hover:bg-m-primary-dark">
          Ir a ingresar
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-4">
      <TextInput
        name="password"
        type="password"
        autoComplete="new-password"
        placeholder="Contraseña nueva"
        aria-label="Contraseña nueva"
        minLength={PASSWORD_MIN}
        maxLength={72}
        required
      />
      <TextInput
        name="confirm"
        type="password"
        autoComplete="new-password"
        placeholder="Repetí la contraseña"
        aria-label="Repetí la contraseña"
        minLength={PASSWORD_MIN}
        maxLength={72}
        required
      />
      <p className="text-xs text-pub-muted">Mínimo {PASSWORD_MIN} caracteres.</p>
      {state?.error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="mt-2 flex items-center justify-center gap-2">
        {pending ? (
          <>
            <Loader2 size={16} className="animate-spin" aria-hidden />
            Guardando…
          </>
        ) : (
          "Guardar contraseña"
        )}
      </Button>
      {state?.expired ? (
        <Link href={recoverHref} className={AUTH_LINK}>
          Pedir un enlace nuevo
        </Link>
      ) : null}
    </form>
  );
}
