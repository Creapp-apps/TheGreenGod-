import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { setPassword } from "./actions";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Elegí tu contraseña", robots: { index: false, follow: false } };

/**
 * Fijar la contraseña con un enlace de invitación o de recuperación. El GET solo muestra el formulario: el token
 * se gasta recién en el POST (server action). Referrer-Policy: no-referrer y Cache-Control: no-store vienen de
 * next.config.ts (headers), así el token de la URL no se filtra a otros sitios ni queda en caché.
 */
export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <AuthCard title="Elegí tu contraseña" subtitle="La vas a usar para ingresar con tu email.">
      <SetPasswordForm action={setPassword.bind(null, token)} />
    </AuthCard>
  );
}
