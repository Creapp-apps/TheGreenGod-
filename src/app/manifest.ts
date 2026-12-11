import type { MetadataRoute } from "next";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";

// Manifiesto de la app instalable. Depende del Host (cada ONG tiene su nombre, color e ícono), así que se arma por pedido.
// Al abrir la app instalada se entra directo al panel; el login lo resuelve el propio panel si no hay sesión.
export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const branding = await getBranding();
  const { name } = brandIdentity(branding);
  const platform = branding.tenantId === PLATFORM_TENANT_ID;
  const color = branding.palette.primary;
  return {
    id: platform ? "/plataforma" : "/admin",
    name,
    short_name: name.length > 12 ? name.slice(0, 12).trimEnd() : name,
    description: `Panel de ${name}: bandeja de mensajes, trámites y socios.`,
    lang: "es-AR",
    start_url: platform ? "/plataforma" : "/admin",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: color,
    icons: [
      { src: "/api/pwa-icon?s=192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/api/pwa-icon?s=512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/api/pwa-icon?s=512&m=1", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
