import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Green God",
  description: "CRM + bot de atención",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-AR" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
