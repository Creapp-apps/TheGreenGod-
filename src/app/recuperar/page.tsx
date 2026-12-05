import type { Metadata } from "next";
import { connection } from "next/server";
import { BrandStyle } from "@/components/brand/brand-style";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { authPageMetadata } from "@/lib/brand/metadata";
import { AuthCard } from "@/components/auth/auth-card";
import { RecoverForm } from "./recover-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return authPageMetadata(await getBranding(), "Recuperar contraseña");
}

// Referrer-Policy: no-referrer y Cache-Control: no-store vienen de next.config.ts (headers).
export default async function RecoverPage() {
  await connection();
  const brand = await getBranding();
  return (
    <>
      <BrandStyle />
      <AuthCard brand={brandIdentity(brand)} title="Recuperar contraseña" subtitle="Escribí el email con el que ingresás y te mandamos un enlace.">
        <RecoverForm />
      </AuthCard>
    </>
  );
}
