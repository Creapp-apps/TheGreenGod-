import type { Metadata } from "next";
import { Bricolage_Grotesque, Public_Sans } from "next/font/google";
import { BrandStyle } from "@/components/brand/brand-style";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import { brandIdentity } from "@/lib/brand/identity";
import { getBranding } from "@/lib/brand/branding";
import { brandMetadata, metaName } from "@/lib/brand/metadata";
import { getPublicContact } from "@/lib/org/public-contact";
import { AvisoLegal } from "@/components/legal/aviso-legal";
import { SelloReprocann } from "@/components/legal/sello-reprocann";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const sans = Public_Sans({ subsets: ["latin"], variable: "--font-public-sans", display: "swap" });

// Espacio privado del paciente: lee la ONG del Host y la sesión del paciente; nunca se prerenderiza ni se indexa.
export const dynamic = "force-dynamic";

// Lo que se ve al pasar el enlace por WhatsApp: «Portal de pacientes | <ONG>», una descripción y la tarjeta social de la ONG.
export async function generateMetadata(): Promise<Metadata> {
  const brand = await getBranding();
  const name = metaName(brand);
  const title = "Portal de pacientes";
  const description = `Tu espacio privado de paciente en ${name}.`;
  const base = brandMetadata(brand, description);
  return {
    ...base,
    title: { absolute: `${title} | ${name}` },
    description,
    openGraph: { ...base.openGraph, title: `${title} | ${name}`, description },
    twitter: { ...base.twitter, title: `${title} | ${name}`, description },
    robots: { index: false, follow: false },
  };
}

export default async function PacienteLayout({ children }: { children: React.ReactNode }) {
  const [branding, contact] = await Promise.all([getBranding(), getPublicContact()]);
  const identity = brandIdentity(branding);
  return (
    <BrandIdentityProvider value={identity}>
      <div className={`${display.variable} ${sans.variable} pub-root min-h-dvh overflow-x-clip bg-pub-night font-pub-sans text-pub-on-night antialiased [color-scheme:dark]`}>
        <BrandStyle />
        <div className="mx-auto w-full max-w-xl px-4 pt-4"><SelloReprocann variant="compacto" registro={contact.reprocann} /></div>
        <main className="mx-auto flex min-h-[calc(100dvh-6rem)] w-full max-w-xl flex-col px-4 py-6 sm:py-10">{children}</main>
        <footer className="mx-auto w-full max-w-xl space-y-3 px-4 pb-8 text-center">
          <SelloReprocann registro={contact.reprocann} />
          <AvisoLegal nivel="pie" />
        </footer>
      </div>
    </BrandIdentityProvider>
  );
}
