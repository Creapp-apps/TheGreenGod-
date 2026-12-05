"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { AUTH_LINK } from "@/components/auth/auth-card";
import { Button, TextInput } from "@/components/mobile";
import { requestPasswordReset, type ResetRequestState } from "./actions";

/** Formulario de recuperación. /plataforma/recuperar le pasa su propia action y su login. */
export function RecoverForm({
  action: submit = requestPasswordReset,
  loginHref = "/login",
}: {
  action?: (prev: ResetRequestState, formData: FormData) => Promise<ResetRequestState>;
  loginHref?: string;
}) {
  const [state, action, pending] = useActionState(submit, undefined);

  if (state?.message) {
    return (
      <div className="grid gap-4">
        <p role="status" className="rounded-xl border border-pub-line bg-pub-mist px-4 py-3 text-sm text-pub-ink">
          {state.message}
        </p>
        <Link href={loginHref} className={AUTH_LINK}>
          Volver a ingresar
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-4">
      <TextInput name="email" type="email" autoComplete="email" placeholder="Email" aria-label="Email" required />
      {state?.error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="mt-2 flex items-center justify-center gap-2">
        {pending ? (
          <>
            <Loader2 size={16} className="animate-spin" aria-hidden />
            Enviando…
          </>
        ) : (
          "Mandarme el enlace"
        )}
      </Button>
      <Link href={loginHref} className={AUTH_LINK}>
        Volver a ingresar
      </Link>
    </form>
  );
}
