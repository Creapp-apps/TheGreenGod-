import { ImageResponse } from "next/og";
import { getBranding } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { metaName } from "@/lib/brand/metadata";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import { knockOutWhite } from "@/lib/brand/og-logo";

// Tarjeta social por defecto (WhatsApp, Instagram, etc.): fondo "night" de la marca de la ONG del pedido, logo sin fondo
// blanco y nombre. Solo se usa si la ONG no subió una imagen social propia (brandMetadata no pone og:image en ese caso).
export const alt = "Tarjeta de la organización";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  const brand = await getBranding();
  const { night, onNight, onNightDim, accent } = brand.palette;
  const name = metaName(brand);
  const tagline = sanitizeMetaText(brand.tagline, 90);

  const raw = await fetchLogoBytes(brand.logoMarkUrl ?? brand.logoWordmarkUrl, brand.tenantId);
  const cut = raw ? await knockOutWhite(raw) : null;
  const logo = cut ? `data:image/png;base64,${Buffer.from(cut).toString("base64")}` : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 20,
          background: `radial-gradient(circle at 50% 38%, ${accent}70 0%, ${night} 70%)`,
          color: onNight,
          padding: 60,
        }}
      >
        {logo && (
          <img src={logo} alt="" height={340} style={{ height: 340, objectFit: "contain" }} />
        )}
        <div style={{ display: "flex", fontSize: logo ? 54 : 88, fontWeight: 700, letterSpacing: -1, textAlign: "center" }}>{name}</div>
        {tagline && <div style={{ display: "flex", fontSize: 28, color: onNightDim, textAlign: "center" }}>{tagline}</div>}
      </div>
    ),
    size,
  );
}
