import { BRAND_ASSET_DIMENSIONS_MESSAGE, type BrandAssetErrorCode } from "@/lib/brand/assets";

/** Mensajes es-AR de los errores de subida de logos (BrandAssetError.code). */
export const LOGO_ERROR_MESSAGES: Record<BrandAssetErrorCode, string> = {
  tipo: "El archivo tiene que ser una imagen PNG, JPG o WebP. No se aceptan SVG ni otros formatos.",
  tamano: "La imagen pesa más de 500 KB. Probá con una más liviana.",
  kind: "Ese tipo de logo no existe.",
  dimensiones: BRAND_ASSET_DIMENSIONS_MESSAGE,
};

export const LOGO_GENERIC_ERROR = "No pudimos subir el logo. Probá de nuevo.";
export const LOGO_MISSING_FILE = "Elegí una imagen para subir.";
