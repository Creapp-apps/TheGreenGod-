import { getBranding } from "@/lib/brand/branding";
import { brandStyleCss } from "@/lib/brand/css";

/** Inyecta las variables de color de la ONG del pedido. Solo hex validados (brandStyleCss lanza si no). */
export async function BrandStyle() {
  const { palette } = await getBranding();
  return <style dangerouslySetInnerHTML={{ __html: brandStyleCss(palette) }} />;
}
