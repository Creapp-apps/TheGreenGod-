import { safeNext } from "@/lib/mcp/oauth-next";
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

const NOTICES: Record<string, string> = {
  inactividad: "Cerramos tu sesión por inactividad. Las conexiones con asistentes (MCP) se cortaron: hay que volver a conectarlas.",
  "sesion-cerrada": "Cerraste sesión. Las conexiones con asistentes (MCP) se cortaron.",
};

export default async function LoginPage({ searchParams }: { searchParams?: Promise<{ aviso?: string; next?: string }> } = {}) {
  const [brand, sp] = await Promise.all([getBranding(), searchParams]);
  const notice = sp?.aviso ? NOTICES[sp.aviso] : undefined;
  return (
    <>
      <BrandStyle />
      <LoginForm brand={brandIdentity(brand)} notice={notice} next={safeNext(sp?.next) ?? undefined} />
    </>
  );
}
