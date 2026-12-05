import type { Metadata } from "next";
import { BrandStyle } from "@/components/brand/brand-style";
import { MobileTableLabels } from "@/components/admin/mobile-table-labels";
import { AdminDial } from "@/components/admin/admin-dial";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { navFor } from "@/components/admin/nav-config";
import { getSessionProfile, requireStaff } from "@/lib/auth/roles";
import { loginEmailOf } from "@/lib/identity/users";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { brandMetadata } from "@/lib/brand/metadata";
import { signOut } from "@/app/login/actions";

// Título con el nombre de la ONG del pedido y su favicon; el panel nunca se indexa.
export async function generateMetadata(): Promise<Metadata> {
  return { ...brandMetadata(await getBranding()), robots: { index: false, follow: false } };
}

// Acceso: staff activo (todo rol salvo Paciente). Cada sección se protege además en su
// propia página con requirePermission.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireStaff();
  const brand = brandIdentity(await getBranding());
  const profile = await getSessionProfile();
  // El email de Auth es un alias interno: se muestra el email de ingreso real (tenant_users); si no hay, ninguno.
  const email = profile ? await loginEmailOf(profile.tenantId, profile.id) : null;

  // Entrada secuencial (solo al montar el layout, o sea tras el login): sidebar,
  // marca, ítems del menú uno por uno, y por último el contenido.
  const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;
  // Menú según los permisos del rol (las páginas y acciones también los exigen).
  const groups = profile && profile.active ? navFor(profile.role) : [];

  return (
    <div className="admin-theme flex min-h-dvh flex-col md:flex-row">
      <BrandStyle />
      <AdminSidebar brandName={brand.name} markUrl={brand.markUrl} email={email} groups={groups} signOut={signOut} />
      <MobileTableLabels />
      <AdminDial email={email} groups={groups} signOut={signOut} />
      <main style={d(0.45)} className="tgg-rise min-w-0 flex-1 p-4 md:p-6">
        {children}
      </main>
    </div>
  );
}
