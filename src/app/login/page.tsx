"use client";

import { useActionState, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { signIn } from "./actions";

// Prefill de conveniencia SOLO en desarrollo, leído de variables locales (.env.local,
// ignorado por git). Nunca se escriben credenciales en el código. En producción van vacíos.
const DEV_LOGIN =
  process.env.NODE_ENV !== "production"
    ? {
        email: process.env.NEXT_PUBLIC_DEV_LOGIN_EMAIL ?? "",
        password: process.env.NEXT_PUBLIC_DEV_LOGIN_PASSWORD ?? "",
      }
    : { email: "", password: "" };

const inputClass =
  "h-11 w-full rounded-lg border border-pub-line bg-white px-3 text-sm text-pub-ink " +
  "placeholder:text-pub-muted/60 outline-none transition-[border-color,box-shadow] " +
  "focus:border-pub-green-600 focus:ring-4 focus:ring-pub-green-600/15";

export default function LoginPage() {
  const [state, action, pending] = useActionState(signIn, undefined);
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const leaving = Boolean(state?.success);

  // Precarga el panel para que la entrada sea inmediata.
  useEffect(() => {
    router.prefetch("/admin");
  }, [router]);

  // Login OK: la card sale con animación y recién ahí navegamos al panel.
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => router.replace("/admin"), 420);
    return () => clearTimeout(t);
  }, [leaving, router]);

  const busy = pending || leaving;
  const rise = (d: number) => ({ "--d": `${d}s` }) as React.CSSProperties;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-pub-mist px-5 py-10 font-(family-name:--font-pub-sans)">
      {/* Resplandor verde de fondo, sutil */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(44,117,84,0.16),transparent_70%),radial-gradient(40%_35%_at_85%_100%,rgba(184,242,74,0.12),transparent_70%)]"
      />

      <div className={`relative w-full max-w-[420px] rounded-2xl border border-pub-line bg-white p-6 shadow-[0_24px_60px_-28px_rgba(23,68,50,0.35)] sm:p-8 ${leaving ? "tgg-leave" : "tgg-rise"}`}>
        <div className="flex flex-col items-center gap-4 text-center">
          <div style={rise(0.1)} className="tgg-rise relative flex size-24 items-center justify-center rounded-full bg-gradient-to-b from-pub-green-100 to-transparent">
            <div className="flex size-[76px] items-center justify-center rounded-full bg-white ring-1 ring-inset ring-pub-line shadow-xs">
              <Image
                src="/logo-thegreengod.png"
                alt="The Green God"
                width={800}
                height={614}
                priority
                className="h-12 w-auto"
              />
            </div>
          </div>

          <div style={rise(0.2)} className="tgg-rise space-y-1.5">
            <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold tracking-tight text-pub-ink">
              Ingresar
            </h1>
            <p className="text-sm text-pub-muted">
              Ingresá con tu cuenta de staff.
            </p>
          </div>
        </div>

        <div className="my-6 h-px w-full bg-pub-line" />

        <form action={action} style={rise(0.3)} className="tgg-rise grid gap-4">
          <div className="grid gap-2">
            <label htmlFor="email" className="text-sm font-medium text-pub-ink">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={DEV_LOGIN.email}
              placeholder="tu@email.com"
              required
              className={inputClass}
            />
          </div>

          <div className="grid gap-2">
            <label
              htmlFor="password"
              className="text-sm font-medium text-pub-ink"
            >
              Contraseña
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                defaultValue={DEV_LOGIN.password}
                placeholder="Tu contraseña"
                required
                className={`${inputClass} pe-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={
                  showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                }
                aria-pressed={showPassword}
                aria-controls="password"
                className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-e-lg text-pub-muted transition-colors outline-none hover:text-pub-ink focus-visible:ring-4 focus-visible:ring-pub-green-600/15"
              >
                {showPassword ? (
                  <EyeOff size={16} aria-hidden />
                ) : (
                  <Eye size={16} aria-hidden />
                )}
              </button>
            </div>
          </div>

          {state?.error ? (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {state.error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-pub-green-700 text-sm font-medium text-white transition-colors outline-none hover:bg-pub-green-800 focus-visible:ring-4 focus-visible:ring-pub-green-600/30 disabled:opacity-70"
          >
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden />
                Ingresando…
              </>
            ) : (
              "Ingresar"
            )}
          </button>
        </form>
      </div>
    </main>
  );
}
