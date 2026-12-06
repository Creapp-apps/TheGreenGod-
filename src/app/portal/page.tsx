import { redirect } from "next/navigation";
import { brandIdentity } from "@/lib/brand/identity";
import { getBranding } from "@/lib/brand/branding";
import { PortalExperience } from "@/components/portal/portal-experience";
import { getPortalState } from "@/lib/portal/store";
import { getOngTenant } from "@/lib/tenant/current";

export const dynamic = "force-dynamic";

// ?vista=1: vista previa para quien administra (cupos simulados, no toca la base; ?tomados=N y ?escena=a|b la ajustan).
// Sin vista, es el portal real: el estado sale de la base y la compuerta del proxy decide quién llega acá.
export default async function PortalPage({ searchParams }: { searchParams: Promise<{ tomados?: string; escena?: string; vista?: string }> }) {
  const { tomados, escena, vista } = await searchParams;
  const tenant = await getOngTenant();
  const brand = brandIdentity(await getBranding());
  const forceTier = escena === "a" || escena === "b" ? escena : undefined;
  if (vista === "1") {
    const n = Number.parseInt(tomados ?? "", 10);
    return <PortalExperience brand={brand} capacity={30} initialTaken={Number.isFinite(n) ? Math.min(30, Math.max(0, n)) : 12} forceTier={forceTier} />;
  }
  // Falla abierto, igual que la compuerta del proxy: si la base no responde, el sitio sigue accesible.
  let state;
  try {
    state = await getPortalState(tenant.id);
  } catch {
    console.error("[portal] no se pudo leer el estado del portal");
    redirect("/");
  }
  if (state.mode === "off") redirect("/");
  return <PortalExperience brand={brand} capacity={state.capacity} live={state} forceTier={forceTier} />;
}
