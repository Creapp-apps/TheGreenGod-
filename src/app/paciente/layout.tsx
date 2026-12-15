import type { Metadata } from "next";
import { Bricolage_Grotesque, Public_Sans } from "next/font/google";
import { BrandStyle } from "@/components/brand/brand-style";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import { brandIdentity } from "@/lib/brand/identity";
import { getBranding } from "@/lib/brand/branding";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const sans = Public_Sans({ subsets: ["latin"], variable: "--font-public-sans", display: "swap" });

// Espacio privado del paciente: lee la ONG del Host y la sesión del paciente; nunca se prerenderiza ni se indexa.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mi espacio", robots: { index: false, follow: false } };

export default async function PacienteLayout({ children }: { children: React.ReactNode }) {
  const identity = brandIdentity(await getBranding());
  return (
    <BrandIdentityProvider value={identity}>
      <div className={`${display.variable} ${sans.variable} pub-root min-h-dvh overflow-x-clip bg-pub-night font-pub-sans text-pub-on-night antialiased [color-scheme:dark]`}>
        <BrandStyle />
        <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 py-6 sm:py-10">{children}</main>
      </div>
    </BrandIdentityProvider>
  );
}
