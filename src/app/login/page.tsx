"use client";

import { useActionState } from "react";
import { signIn } from "./actions";

// Prefill de conveniencia SOLO en desarrollo. En producción los campos van vacíos.
const DEV_LOGIN =
  process.env.NODE_ENV !== "production"
    ? { email: "admin@thegreengod.dev", password: "TheGreenGod2026!" }
    : { email: "", password: "" };

export default function LoginPage() {
  const [state, action, pending] = useActionState(signIn, undefined);

  return (
    <main className="flex min-h-dvh items-center justify-center px-5">
      <div className="w-full max-w-sm rounded-2xl border p-8">
        <p className="text-sm opacity-70">The Green God</p>
        <h1 className="mt-1 text-2xl font-semibold">Ingresar</h1>
        <p className="mt-2 text-sm opacity-70">
          Ingresá con tu cuenta de staff.
        </p>

        <form action={action} className="mt-6 grid gap-4">
          <div className="grid gap-2">
            <label htmlFor="email" className="text-sm">Email</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={DEV_LOGIN.email}
              required
              className="rounded-md border bg-transparent px-3 py-2"
            />
          </div>
          <div className="grid gap-2">
            <label htmlFor="password" className="text-sm">Contraseña</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              defaultValue={DEV_LOGIN.password}
              required
              className="rounded-md border bg-transparent px-3 py-2"
            />
          </div>

          {state?.error ? (
            <p role="alert" className="text-sm text-red-600">{state.error}</p>
          ) : null}

          <button
            type="submit"
            disabled={pending}
            className="mt-2 rounded-md bg-foreground px-3 py-2 text-background disabled:opacity-60"
          >
            {pending ? "Ingresando…" : "Ingresar"}
          </button>
        </form>
      </div>
    </main>
  );
}
