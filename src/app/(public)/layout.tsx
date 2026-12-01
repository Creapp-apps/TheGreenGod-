import type { Metadata } from "next";
import { Public_Sans, Source_Serif_4 } from "next/font/google";
import { ChatWidget } from "@/components/publico/chat-widget";
import { SiteFooter } from "@/components/publico/site-footer";
import { SiteHeader } from "@/components/publico/site-header";
import { SPLASH_BOOT_SCRIPT } from "@/components/publico/splash-boot";
import { SplashScreen } from "@/components/publico/splash-screen";

const serif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-source-serif",
  display: "swap",
});
const sans = Public_Sans({
  subsets: ["latin"],
  variable: "--font-public-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "The Green God", template: "%s | The Green God" },
  description: "Tramitá tu REPROCANN y reservá tu turno médico.",
};

// Sitio público: siempre claro (blanco + verde), independiente del tema del admin.
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`${serif.variable} ${sans.variable} flex min-h-dvh flex-col bg-pub-paper font-pub-sans text-pub-ink antialiased [color-scheme:light]`}
    >
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-pub-green-700 focus:px-4 focus:py-2 focus:text-white"
      >
        Saltar al contenido
      </a>
      <script dangerouslySetInnerHTML={{ __html: SPLASH_BOOT_SCRIPT }} />
      <SplashScreen />
      <SiteHeader />
      <main id="contenido" className="flex flex-1 flex-col">
        {children}
      </main>
      <SiteFooter />
      <ChatWidget />
    </div>
  );
}
