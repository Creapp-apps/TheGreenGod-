import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { brandIdentity } from "@/lib/brand/identity";
import { brandingFromRow } from "@/lib/brand/branding";
import { brandStyleCss } from "@/lib/brand/css";
import { BASE_PALETTE } from "@/lib/brand/defaults";
import { getInactiveTenantBrand } from "@/lib/platform/inactive-brand";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenant } from "@/lib/tenant/current";

// El proxy reescribe acá TODA ruta de una ONG suspendida o cancelada (503, sin caché). Es genérica a propósito:
// nombre y marca de la ONG, sin motivo, sin fechas y sin ningún dato de negocio. Vive fuera de (public) porque ese
// layout lee datos de la ONG con getTenantDb, que rechaza a las ONG inactivas.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Servicio no disponible", robots: { index: false, follow: false } };

export default async function ServicioNoDisponiblePage() {
  const tenant = await getTenant();
  if (tenant.id === PLATFORM_TENANT_ID) notFound();
  let brand: Awaited<ReturnType<typeof getInactiveTenantBrand>>;
  try {
    brand = await getInactiveTenantBrand(tenant.id, tenant.name);
  } catch {
    // Nunca 500: marca base con el nombre firmado por el proxy y sin logo.
    brand = brandingFromRow(null, { id: tenant.id, name: tenant.name }, () => null);
  }
  if (!brand) notFound(); // la ONG está activa (o en alta): la página no existe para ella
  const { name, markUrl, wordmarkUrl } = brandIdentity(brand);
  const logo = wordmarkUrl ?? markUrl;
  const p = brand.palette ?? BASE_PALETTE;
  return (
    <div className="pub-root flex min-h-dvh flex-col items-center justify-center gap-6 bg-pub-mist px-6 text-center font-sans text-pub-ink [color-scheme:light]">
      <style dangerouslySetInnerHTML={{ __html: brandStyleCss(p) }} />
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- logo público de la ONG (URL ya validada contra el bucket de marca)
        <img src={logo} alt={name} className="h-16 w-auto max-w-[240px] object-contain" />
      ) : null}
      <main className="flex max-w-md flex-col items-center gap-3">
        <h1 className="text-2xl font-semibold text-pub-green-800">{name}</h1>
        <p className="text-lg font-medium">Servicio no disponible</p>
        <p className="text-base text-pub-muted">Este sitio no está disponible por el momento. Volvé a intentarlo más tarde.</p>
      </main>
    </div>
  );
}
