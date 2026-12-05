import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RecoverForm } from "@/app/recuperar/recover-form";
import { isPlatformRequest } from "@/lib/platform/auth";
import { PlatformCard } from "../platform-card";
import { requestPlatformPasswordReset } from "./actions";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false, follow: false } };

// Solo en el host de plataforma. Cabeceras (no-referrer, no-store, noindex) desde next.config.ts.
export default async function PlatformRecoverPage() {
  if (!(await isPlatformRequest())) notFound();
  return (
    <PlatformCard title="Recuperar contraseña" subtitle="Escribí el email de tu cuenta de plataforma y te mandamos un enlace.">
      <RecoverForm action={requestPlatformPasswordReset} loginHref="/plataforma/login" />
    </PlatformCard>
  );
}
