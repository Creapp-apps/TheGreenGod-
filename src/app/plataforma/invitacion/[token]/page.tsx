import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SetPasswordForm } from "@/app/invitacion/[token]/set-password-form";
import { isPlatformRequest } from "@/lib/platform/auth";
import { PlatformCard } from "../../platform-card";
import { setPlatformPassword } from "./actions";

export const metadata: Metadata = { title: "Elegí tu contraseña", robots: { index: false, follow: false } };

/**
 * Enlace de invitación o recuperación del superadmin (solo en el host de plataforma). El GET solo muestra el
 * formulario: el token se gasta recién en el POST. Referrer-Policy: no-referrer, Cache-Control: no-store y
 * X-Robots-Tag vienen de next.config.ts (headers de /plataforma/:path*).
 */
export default async function PlatformInvitationPage({ params }: { params: Promise<{ token: string }> }) {
  if (!(await isPlatformRequest())) notFound();
  const { token } = await params;
  return (
    <PlatformCard title="Elegí tu contraseña" subtitle="Después vas a ingresar y usar la verificación en dos pasos (obligatoria).">
      <SetPasswordForm
        action={setPlatformPassword.bind(null, token)}
        loginHref="/plataforma/login"
        recoverHref="/plataforma/recuperar"
        successText="Listo, guardamos tu contraseña. Ingresá ahora: si todavía no activaste la verificación en dos pasos, te la vamos a pedir al entrar."
      />
    </PlatformCard>
  );
}
