"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { definirClave } from "./actions";

const input =
  "h-11 w-full rounded-lg border border-pub-line bg-white px-3 text-sm text-pub-ink outline-none transition focus:border-pub-green-600 focus:ring-4 focus:ring-pub-green-600/15";

export function DefinirClaveForm() {
  const [state, action, pending] = useActionState(definirClave, undefined);
  return (
    <form action={action} className="mt-5 space-y-4">
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-pub-ink">Contraseña nueva</span>
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className={input} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-pub-ink">Repetila</span>
        <input name="confirm" type="password" autoComplete="new-password" minLength={10} required className={input} />
      </label>
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-pub-green-700 text-sm font-semibold text-white transition hover:bg-pub-green-800 disabled:opacity-60"
      >
        {pending && <Loader2 className="size-4 animate-spin" />}
        Guardar y entrar
      </button>
    </form>
  );
}
