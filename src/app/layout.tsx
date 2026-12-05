import type { Metadata } from "next";
import { Bricolage_Grotesque, Public_Sans } from "next/font/google";
import "./globals.css";

// Fuentes de la plataforma disponibles en toda la app (sitio público, login, admin y sistema móvil).
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const sans = Public_Sans({ subsets: ["latin"], variable: "--font-public-sans", display: "swap" });

export const metadata: Metadata = {
  // Neutra: las páginas de cada ONG ponen su nombre con generateMetadata; plataforma y errores quedan en MiONG.
  title: "MiONG",
  // Favicon neutro de MiONG: lo heredan las páginas sin icono propio (plataforma, errores, ONG sin favicon). Una ONG con
  // favicon lo reemplaza desde su generateMetadata (el icono de un hijo pisa el del padre). Sin app/favicon.ico a propósito.
  icons: { icon: "/miong/favicon.png" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-AR" suppressHydrationWarning>
      <body className={`${display.variable} ${sans.variable}`}>{children}</body>
    </html>
  );
}
