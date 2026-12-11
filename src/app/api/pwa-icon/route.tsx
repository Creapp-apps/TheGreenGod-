import { ImageResponse } from "next/og";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";

// Ícono de la app instalada: color de la ONG con su isotipo (o la inicial si no cargó logo). `m=1`: versión «maskable»
// (el sistema la recorta en círculo/squircle, por eso el contenido queda dentro del 60 % central).
export const dynamic = "force-dynamic";

const SIZES = new Set([180, 192, 512]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const asked = Number(url.searchParams.get("s"));
  const size = SIZES.has(asked) ? asked : 512;
  const maskable = url.searchParams.get("m") === "1";
  const branding = await getBranding();
  const { name, markUrl } = brandIdentity(branding);
  // satori no dibuja SVG por <img>: solo se usa un logo raster.
  const logo = markUrl && !/\.svg$/i.test(new URL(markUrl).pathname) ? markUrl : null;
  const initial = (name.trim()[0] ?? "M").toUpperCase();
  const inner = Math.round(size * (maskable ? 0.6 : 0.72));

  return new ImageResponse(
    (
      <div style={{ width: size, height: size, display: "flex", alignItems: "center", justifyContent: "center", background: branding.palette.primary }}>
        <div
          style={{
            width: inner,
            height: inner,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: logo ? "#ffffff" : "transparent",
            borderRadius: Math.round(inner * 0.22),
            color: "#ffffff",
            fontSize: Math.round(inner * 0.7),
            fontWeight: 700,
          }}
        >
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} width={Math.round(inner * 0.8)} height={Math.round(inner * 0.8)} style={{ objectFit: "contain" }} alt="" />
          ) : (
            initial
          )}
        </div>
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=3600, must-revalidate" } },
  );
}
