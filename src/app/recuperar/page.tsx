import type { Metadata } from "next";
import { connection } from "next/server";
import { AuthCard } from "@/components/auth/auth-card";
import { RecoverForm } from "./recover-form";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false, follow: false } };

// Referrer-Policy: no-referrer y Cache-Control: no-store vienen de next.config.ts (headers).
export default async function RecoverPage() {
  await connection();
  return (
    <AuthCard title="Recuperar contraseña" subtitle="Escribí el email con el que ingresás y te mandamos un enlace.">
      <RecoverForm />
    </AuthCard>
  );
}
