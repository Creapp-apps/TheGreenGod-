import type { Metadata } from "next";
import Link from "next/link";
import { AUTH_LINK } from "@/components/auth/auth-card";
import { PlatformCard } from "../platform-card";
import { PlatformLoginForm } from "./login-form";

export const metadata: Metadata = { title: "Ingresar", robots: { index: false, follow: false } };

// Sin enlaces al sitio de las ONG: la recuperación del superadmin es la del host de plataforma (/plataforma/recuperar).
export default function PlatformLoginPage() {
  return (
    <PlatformCard title="Plataforma" subtitle="Ingresá con tu cuenta de administración de la plataforma.">
      <div className="grid gap-4">
        <PlatformLoginForm />
        <Link href="/plataforma/recuperar" className={AUTH_LINK}>
          Olvidé mi contraseña
        </Link>
      </div>
    </PlatformCard>
  );
}
