import { redirect } from "next/navigation";
import { requirePlatformSession } from "@/lib/platform/auth";
import { prepareMfa } from "@/lib/platform/mfa";
import { platformSignOut } from "../login/actions";
import { PlatformCard } from "../platform-card";
import { EnrollPanel } from "./enroll-panel";
import { MfaForm } from "./mfa-form";

/**
 * Segundo factor del superadmin (obligatorio). El GET solo lee los factores. Sin factor verificado: el botón
 * "Generar código QR" enrola un TOTP (acción startEnroll) y el primer código lo verifica. Con factor: se pide el
 * código. Si la sesión ya es aal2, va directo al panel.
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
            <li>Generá el código QR y escanealo, o cargá la clave a mano.</li>
            <li>Escribí el código de 6 números que te muestra la app.</li>
          </ol>
          <EnrollPanel />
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
