import type { Metadata } from "next";
import { BrandStyle } from "@/components/brand/brand-style";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { authPageMetadata } from "@/lib/brand/metadata";
import { LoginForm } from "./login-form";

// Muestra el logo, el nombre y los colores de la ONG del Host (header firmado): nunca se prerenderiza ni se comparte.
// Cache-Control: private, no-store viene de next.config.ts (headers).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return authPageMetadata(await getBranding(), "Ingresar");
}

export default async function LoginPage() {
  const brand = await getBranding();
  return (
    <>
      <BrandStyle />
      <LoginForm brand={brandIdentity(brand)} />
    </>
  );
}
