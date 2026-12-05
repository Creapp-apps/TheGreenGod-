import type { Metadata } from "next";
import type { ReactNode } from "react";
import { brandStyleCss } from "@/lib/brand/css";
import { MIONG_BRAND } from "@/lib/brand/defaults";

// Panel de plataforma (superadmin, spec §21 P3): no se indexa ni se enlaza desde ningún sitio público.
// La cabecera X-Robots-Tag y Cache-Control: no-store vienen de next.config.ts (headers de /plataforma/:path*).
export const metadata: Metadata = {
  title: { default: "MiONG", template: "%s | MiONG" },
  robots: { index: false, follow: false },
};

// Colores fijos de MiONG (no de getBranding): estas pantallas jamás toman la marca de una ONG.
const MIONG_CSS = brandStyleCss(MIONG_BRAND.palette);

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: MIONG_CSS }} />
      {children}
    </>
  );
}
