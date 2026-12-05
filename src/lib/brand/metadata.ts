import type { Metadata } from "next";
import { BRAND_ASSET_BUCKET, isBrandAssetPath, type BrandAssetKind } from "./assets";
import type { Branding } from "./branding";
import { MIONG_BRAND } from "./defaults";
import { sanitizeMetaText } from "./sanitize";

export { sanitizeMetaText };

/**
 * Metadata (título, favicon, imagen social) de la ONG del pedido. Funciones puras: reciben la marca ya leída
 * (getBranding) y no guardan nada entre pedidos. Nombre y tagline los escribe la ONG: antes de ir a <title> o a
 * las etiquetas og se les sacan los caracteres de control y los de dirección (bidi), y se limita el largo.
 */

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;

/** Nombre de la ONG apto para <title>. Si queda vacío, el nombre neutro de la plataforma. */
export function metaName(brand: Pick<Branding, "displayName">): string {
  return sanitizeMetaText(brand.displayName, TITLE_MAX) || MIONG_BRAND.name;
}

/**
 * URL pública de un logo, solo si es del bucket de marca y la ruta es una de las que genera uploadBrandAsset para
 * ESTA ONG (isBrandAssetPath). Cualquier otra cosa (otra ONG, otro host raro, ruta rota) → null.
 */
export function brandAssetUrl(tenantId: string, kind: BrandAssetKind, url: string | null): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.search || u.hash || u.username || u.password) return null;
  const marker = `/object/public/${BRAND_ASSET_BUCKET}/`;
  const at = u.pathname.indexOf(marker);
  if (at < 0) return null;
  let path: string;
  try {
    path = decodeURIComponent(u.pathname.slice(at + marker.length));
  } catch {
    return null;
  }
  return isBrandAssetPath(tenantId, kind, path) ? u.toString() : null;
}

/** Título de las pantallas de acceso: "Ingresar | <ONG>", sin indexar. */
export function authPageMetadata(brand: Branding, title: string): Metadata {
  return {
    title: { absolute: `${title} | ${metaName(brand)}` },
    robots: { index: false, follow: false },
    ...faviconOf(brand),
  };
}

function faviconOf(brand: Branding): Pick<Metadata, "icons"> {
  const favicon = brandAssetUrl(brand.tenantId, "favicon", brand.faviconUrl);
  return favicon ? { icons: { icon: favicon } } : {};
}

/** Metadata base de una ONG: título con plantilla, favicon e imagen social. Sin logo → sin etiqueta (nada de otra marca). */
export function brandMetadata(brand: Branding, fallbackDescription?: string): Metadata {
  const name = metaName(brand);
  const description = sanitizeMetaText(brand.tagline, DESCRIPTION_MAX) || fallbackDescription;
  const og = brandAssetUrl(brand.tenantId, "og", brand.ogImageUrl);
  return {
    title: { default: name, template: `%s | ${name}` },
    ...(description ? { description } : {}),
    ...faviconOf(brand),
    openGraph: {
      siteName: name,
      title: name,
      type: "website",
      locale: "es_AR",
      ...(description ? { description } : {}),
      ...(og ? { images: [{ url: og }] } : {}),
    },
    twitter: { card: "summary_large_image", title: name, ...(og ? { images: [og] } : {}) },
  };
}
