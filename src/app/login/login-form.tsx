"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AUTH_LINK } from "@/components/auth/auth-card";
import { BrandLogoFrame } from "@/components/auth/brand-logo";
import { Button, TextInput } from "@/components/mobile";
import type { BrandLogoProps } from "@/components/auth/brand-logo";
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

export function LoginForm({ brand, notice, next }: { brand: BrandLogoProps; notice?: string; next?: string }) {
  const [state, action, pending] = useActionState(signIn, undefined);
  const router = useRouter();
  const leaving = Boolean(state?.success);

  // Precarga el panel para que la entrada sea inmediata.
  useEffect(() => {
    router.prefetch("/admin");
  }, [router]);

  // Login OK: la card sale con animación y recién ahí navegamos al panel.
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => router.replace(next ?? "/admin"), 420);
    return () => clearTimeout(t);
  }, [leaving, router, next]);

  const busy = pending || leaving;
  const rise = (d: number) => ({ "--d": `${d}s` }) as React.CSSProperties;

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-pub-mist px-4 py-10 font-pub-sans">
      {/* Resplandor verde de fondo, sutil */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,color-mix(in_srgb,var(--color-pub-green-600)_16%,transparent),transparent_70%),radial-gradient(40%_35%_at_85%_100%,color-mix(in_srgb,var(--color-pub-lime)_12%,transparent),transparent_70%)]"
      />

      <div className={`relative w-full max-w-[420px] rounded-[28px] bg-white p-4 sm:border sm:border-pub-line sm:p-8 sm:shadow-[0_24px_60px_-28px_color-mix(in_srgb,var(--color-pub-green-800)_35%,transparent)] ${leaving ? "tgg-leave" : "tgg-rise"}`}>
        <div className="flex flex-col items-center gap-4 text-center">
          <BrandLogoFrame brand={brand} style={rise(0.1)} className="tgg-rise" />

          <div style={rise(0.2)} className="tgg-rise space-y-1.5">
            <h1 className="font-(family-name:--font-pub-serif) text-[30px] font-semibold leading-9 text-pub-ink">
              Ingresar
            </h1>
            <p className="text-sm text-pub-muted">
              Ingresá con tu cuenta de staff.
            </p>
          </div>
        </div>

        <div className="my-6 h-px w-full bg-pub-line" />

        <form action={action} style={rise(0.3)} className="tgg-rise grid gap-4">
          <TextInput
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={DEV_LOGIN.email}
            placeholder="Email"
            aria-label="Email"
            required
          />
          <TextInput
            name="password"
            type="password"
            autoComplete="current-password"
            defaultValue={DEV_LOGIN.password}
            placeholder="Contraseña"
            aria-label="Contraseña"
            required
          />

          {notice ? (
            <p role="status" className="rounded-xl border border-pub-line bg-white/60 px-4 py-3 text-sm text-pub-ink">
              {notice}
            </p>
          ) : null}

          {state?.error ? (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {state.error}
            </p>
          ) : null}

          <Button type="submit" disabled={busy} className="mt-2 flex items-center justify-center gap-2">
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden />
                Ingresando…
              </>
            ) : (
              "Ingresar"
            )}
          </Button>
          <Link href="/recuperar" className={AUTH_LINK}>
            Olvidé mi contraseña
          </Link>
        </form>
      </div>
    </main>
  );
}
