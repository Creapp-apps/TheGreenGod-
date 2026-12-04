"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Button, TextInput } from "@/components/mobile";
import { FormError } from "../platform-card";
import { platformSignIn } from "./actions";

export function PlatformLoginForm() {
  const [state, action, pending] = useActionState(platformSignIn, undefined);
  return (
    <form action={action} className="grid gap-4">
      <TextInput name="email" type="email" autoComplete="email" placeholder="Email" aria-label="Email" required />
      <TextInput
        name="password"
        type="password"
        autoComplete="current-password"
        placeholder="Contraseña"
        aria-label="Contraseña"
        required
      />
      <FormError message={state?.error} />
      <Button type="submit" disabled={pending} className="mt-2 flex items-center justify-center gap-2">
        {pending ? (
          <>
            <Loader2 size={16} className="animate-spin" aria-hidden />
            Ingresando…
          </>
        ) : (
          "Ingresar"
        )}
      </Button>
    </form>
  );
}
