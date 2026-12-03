import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gallery } from "./gallery";

export const metadata: Metadata = { title: "UI móvil", robots: { index: false, follow: false } };

// Catálogo interno del sistema móvil: solo en desarrollo.
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Gallery />;
}
