import type { Metadata } from "next";
import { Bricolage_Grotesque, Oswald, Public_Sans } from "next/font/google";
import { BrandStyle } from "@/components/brand/brand-style";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import { brandIdentity } from "@/lib/brand/identity";
import { getBranding } from "@/lib/brand/branding";
import { fillOng } from "@/lib/brand/ong-fill";
import { GREETING } from "@/lib/publico/chat-script";
import { brandMetadata, metaName } from "@/lib/brand/metadata";
import { ChatWidget } from "@/components/publico/chat-widget";
import { SmoothScroll } from "@/components/publico/landing/smooth-scroll";
import { SelloBanda } from "@/components/legal/sello-banda";
import { SiteFooter } from "@/components/publico/site-footer";
import { SiteHeader } from "@/components/publico/site-header";
import { AGE_GATE_BOOT_SCRIPT } from "@/components/publico/age-gate-boot";
import { AgeGate } from "@/components/publico/age-gate";
import { SPLASH_BOOT_SCRIPT } from "@/components/publico/splash-boot";
import { SplashScreen } from "@/components/publico/splash-screen";

const condensed = Oswald({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-oswald", display: "swap" });
const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-bricolage",
  display: "swap",
});
const sans = Public_Sans({
  subsets: ["latin"],
  variable: "--font-public-sans",
  display: "swap",
});

// Todo el sitio público lee datos de la ONG del Host (header firmado por el proxy): nunca se prerenderiza ni se
// comparte entre ONG. `headers()` ya lo vuelve dinámico en Next 16 (docs: 04-functions/headers.md, "Good to know");
// se declara además de forma explícita (02-guides/caching-without-cache-components.md, "dynamic").
export const dynamic = "force-dynamic";

// El nombre, el favicon y la imagen social salen de la marca de la ONG del pedido (nada estático de una ONG).
export async function generateMetadata(): Promise<Metadata> {
  return brandMetadata(await getBranding(), "Tramitá tu REPROCANN y reservá tu turno médico.");
}

// Sitio público: siempre claro (blanco + verde), independiente del tema del admin.
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const branding = await getBranding();
  const identity = brandIdentity(branding);
  const ong = { name: metaName(branding), legalName: null, email: null, phone: null, address: null };
  const greeting = GREETING.map((t) => fillOng(t, ong));
  return (
    <BrandIdentityProvider value={identity}>
    <div
      className={`${display.variable} ${condensed.variable} ${sans.variable} pub-root flex min-h-dvh flex-col bg-pub-night font-pub-sans text-pub-ink antialiased [color-scheme:light]`}
    >
      <BrandStyle />
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-pub-green-700 focus:px-4 focus:py-2 focus:text-white"
      >
        Saltar al contenido
      </a>
      <script dangerouslySetInnerHTML={{ __html: AGE_GATE_BOOT_SCRIPT }} />
      <AgeGate />
      <script dangerouslySetInnerHTML={{ __html: SPLASH_BOOT_SCRIPT }} />
      <SplashScreen />
      <SmoothScroll />
      <SiteHeader />
      <main id="contenido" className="flex flex-1 flex-col">
        {children}
      </main>
      <SelloBanda />
      <SiteFooter />
      <ChatWidget greeting={greeting} />
    </div>
    </BrandIdentityProvider>
  );
}
