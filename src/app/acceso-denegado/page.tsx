import type { Metadata } from "next";
import { BrandStyle } from "@/components/brand/brand-style";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { authPageMetadata } from "@/lib/brand/metadata";
import { signOut } from "@/app/login/actions";
import { Button, MobileScreen, PageHeader } from "@/components/mobile";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return authPageMetadata(await getBranding(), "Acceso denegado");
}

export default async function AccesoDenegadoPage() {
  const brand = await getBranding();
  return (
    <MobileScreen className="bg-pub-mist md:bg-pub-mist">
      <BrandStyle />
      <PageHeader title="Acceso denegado" />
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 pb-16 text-center">
        <p className="text-sm font-semibold text-pub-ink">{brandIdentity(brand).name}</p>
        <p className="max-w-xs text-base leading-snug text-m-body">
          No tenés permiso para ver esta sección. Si recién se actualizó el sistema, volvé a iniciar sesión. Si sigue
          pasando, contactá a un administrador.
        </p>
        {/* Una sesión abierta antes de una actualización puede no traer la ONG: cerrar sesión y volver a entrar lo arregla. */}
        <form action={signOut} className="w-full max-w-xs">
          <Button type="submit" variant="secondary">
            Cerrar sesión
          </Button>
        </form>
      </main>
    </MobileScreen>
  );
}
