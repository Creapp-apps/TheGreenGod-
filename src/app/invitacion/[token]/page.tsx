import type { Metadata } from "next";
import { BrandStyle } from "@/components/brand/brand-style";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { authPageMetadata } from "@/lib/brand/metadata";
import Link from "next/link";
import { AUTH_LINK, AuthCard } from "@/components/auth/auth-card";
import { peekToken } from "@/lib/identity/reset";
import { setPassword } from "./actions";
import { SetPasswordForm } from "./set-password-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return authPageMetadata(await getBranding(), "Elegí tu contraseña");
}

/**
 * Fijar la contraseña con un enlace de invitación o de recuperación. El GET solo muestra el formulario: el token
 * se gasta recién en el POST (server action). Referrer-Policy: no-referrer y Cache-Control: no-store vienen de
 * next.config.ts (headers), así el token de la URL no se filtra a otros sitios ni queda en caché.
 */
export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const [{ token }, brand] = await Promise.all([params, getBranding()]);
  const status = await peekToken(token);
  if (status !== "ok") {
    const text =
      status === "used"
        ? "Este enlace ya se usó. Si ya elegiste tu contraseña, ingresá con tu email. Si no la recordás, podés restablecerla."
        : status === "expired"
          ? "Este enlace venció. Pedí uno nuevo."
          : "Este enlace no es válido. Pedí uno nuevo.";
    return (
      <>
        <BrandStyle />
        <AuthCard brand={brandIdentity(brand)} title="Enlace no disponible" subtitle={text}>
          <div className="grid gap-3">
            <Link href="/login" className="flex min-h-[51px] w-full items-center justify-center rounded-full bg-m-primary px-8 py-4 text-base font-semibold text-white hover:bg-m-primary-dark">
              Ir a ingresar
            </Link>
            <Link href="/recuperar" className={AUTH_LINK}>
              Restablecer mi contraseña
            </Link>
          </div>
        </AuthCard>
      </>
    );
  }
  return (
    <>
      <BrandStyle />
      <AuthCard brand={brandIdentity(brand)} title="Elegí tu contraseña" subtitle="La vas a usar para ingresar con tu email.">
        <SetPasswordForm action={setPassword.bind(null, token)} />
      </AuthCard>
    </>
  );
}
