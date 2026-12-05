import { requirePermission } from "@/lib/auth/roles";
import { BRAND_ASSET_MAX_BYTES } from "@/lib/brand/assets";
import { getBrandingForTenant } from "@/lib/brand/branding";
import { BrandEditor } from "@/components/admin/ajustes/brand-editor";

export const dynamic = "force-dynamic";

export default async function MarcaPage() {
  // El permiso primero; la ONG sale de la sesión verificada.
  const { tenantId } = await requirePermission("marca");
  const brand = await getBrandingForTenant(tenantId);

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Marca</h2>
        <p className="text-sm text-neutral-500">
          Nombre, colores y logos de la organización. Se usan en el sitio, el panel, los comprobantes, los documentos y los mails.
        </p>
      </div>
      <BrandEditor
        maxLogoBytes={BRAND_ASSET_MAX_BYTES}
        initial={{
          displayName: brand.displayName,
          tagline: brand.tagline,
          palette: brand.palette,
          logos: { mark: brand.logoMarkUrl, wordmark: brand.logoWordmarkUrl, favicon: brand.faviconUrl, og: brand.ogImageUrl },
        }}
      />
    </div>
  );
}
