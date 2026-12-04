"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Button, TextInput } from "@/components/mobile";
import { FormError } from "../platform-card";
import { verifyMfa } from "./actions";

export function MfaForm({ factorId, submitLabel }: { factorId: string; submitLabel: string }) {
  const [state, action, pending] = useActionState(verifyMfa, undefined);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="factorId" value={factorId} />
      <TextInput
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]{6,7}"
        maxLength={7}
        placeholder="Código de 6 números"
        aria-label="Código de 6 números"
        required
        autoFocus
      />
      <FormError message={state?.error} />
      <Button type="submit" disabled={pending} className="flex items-center justify-center gap-2">
        {pending ? (
          <>
            <Loader2 size={16} className="animate-spin" aria-hidden />
            Verificando…
          </>
        ) : (
          submitLabel
        )}
      </Button>
    </form>
  );
}
