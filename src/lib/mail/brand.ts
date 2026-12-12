import "server-only";
import { getBrandingForDocument } from "@/lib/brand/branding";
import type { EmailBrand } from "./templates";

/** Marca de la ONG para los mails. Si no se puede leer, undefined: el mail sale en su versión simple. */
export async function emailBrand(tenantId: string): Promise<EmailBrand | undefined> {
  try {
    const b = await getBrandingForDocument(tenantId);
    return { logoUrl: b.logoWordmarkUrl ?? b.logoMarkUrl, tagline: b.tagline, primary: b.palette.primary, tint: b.palette.tint, ink: b.palette.ink };
  } catch {
    return undefined;
  }
}
