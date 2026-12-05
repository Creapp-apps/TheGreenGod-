import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BrandStyle } from "@/components/brand/brand-style";

// Panel de plataforma (superadmin, spec §21 P3): no se indexa ni se enlaza desde ningún sitio público.
// La cabecera X-Robots-Tag y Cache-Control: no-store vienen de next.config.ts (headers de /plataforma/:path*).
export const metadata: Metadata = {
  title: "Plataforma",
  robots: { index: false, follow: false },
};

export default function PlatformLayout({ children }: { children: ReactNode }) {
  // En el host de plataforma getBranding() devuelve la marca MiONG fija (sin ir a la base): nada de otra ONG ni del fallback TGG.
  return (
    <>
      <BrandStyle />
      {children}
    </>
  );
}
