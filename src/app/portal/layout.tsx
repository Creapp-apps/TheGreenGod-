import type { Metadata } from "next";
import { Oswald } from "next/font/google";

const condensed = Oswald({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-oswald", display: "swap" });

// Prototipo: no se indexa.
export const metadata: Metadata = {
  title: "Ingreso privado",
  robots: { index: false, follow: false },
};

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${condensed.variable} pub-root min-h-dvh bg-pub-night font-pub-sans text-pub-on-night antialiased`}>
      {children}
    </div>
  );
}
