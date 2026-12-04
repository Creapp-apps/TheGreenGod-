import { redirect } from "next/navigation";
import { requirePlatformSession } from "@/lib/platform/auth";
import { prepareMfa } from "@/lib/platform/mfa";
import { platformSignOut } from "../login/actions";
import { PlatformCard } from "../platform-card";
import { MfaForm } from "./mfa-form";

/**
 * Segundo factor del superadmin (obligatorio). Sin factor verificado: se enrola un TOTP (QR y secreto) y el
 * primer código lo verifica. Con factor: se pide el código. Si la sesión ya es aal2, va directo al panel.
 */
export default async function PlatformMfaPage() {
  const session = await requirePlatformSession();
  if (session.currentLevel === "aal2") redirect("/plataforma");

  const step = await prepareMfa();
  const signOutButton = (
    <form action={platformSignOut}>
      <button type="submit" className="flex min-h-11 w-full items-center justify-center rounded-full px-4 py-2 text-base font-semibold text-m-primary hover:text-m-primary-dark">
        Salir
      </button>
    </form>
  );

  if (step.mode === "error") {
    return (
      <PlatformCard title="Verificación en dos pasos" subtitle="No pudimos preparar la verificación. Probá de nuevo en unos minutos.">
        {signOutButton}
      </PlatformCard>
    );
  }

  if (step.mode === "enroll") {
    return (
      <PlatformCard title="Activá la verificación en dos pasos" subtitle="Es obligatoria para entrar al panel de plataforma.">
        <div className="grid gap-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-pub-muted">
            <li>Abrí tu app de autenticación (Google Authenticator, 1Password, Authy u otra).</li>
            <li>Escaneá el código QR o cargá la clave a mano.</li>
            <li>Escribí el código de 6 números que te muestra la app.</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- el QR es un SVG en data: URL que genera Supabase */}
          <img src={step.qrCode} alt="Código QR para tu app de autenticación" width={180} height={180} className="mx-auto rounded-xl border border-pub-line bg-white p-2" />
          <p className="text-center text-xs text-pub-muted">
            Clave para cargar a mano: <code className="break-all font-mono text-pub-ink">{step.secret}</code>
          </p>
          <MfaForm factorId={step.factorId} submitLabel="Activar y entrar" />
          {signOutButton}
        </div>
      </PlatformCard>
    );
  }

  return (
    <PlatformCard title="Verificación en dos pasos" subtitle="Escribí el código de 6 números de tu app de autenticación.">
      <div className="grid gap-4">
        <MfaForm factorId={step.factorId} submitLabel="Verificar" />
        {signOutButton}
      </div>
    </PlatformCard>
  );
}
