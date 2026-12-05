import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { brandStyleCss } from "@/lib/brand/css";
import { MIONG_BRAND } from "@/lib/brand/defaults";
import { Gallery } from "./gallery";

export const metadata: Metadata = { title: "UI móvil", robots: { index: false, follow: false } };

// Catálogo interno del sistema móvil: solo en desarrollo.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  // Marca MiONG fija (sin getBranding): la página sigue estática y no toca datos de ninguna ONG.
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: brandStyleCss(MIONG_BRAND.palette) }} />
      <Gallery />
    </>
  );
}
