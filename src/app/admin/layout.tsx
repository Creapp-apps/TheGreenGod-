import { MobileTableLabels } from "@/components/admin/mobile-table-labels";
import { AdminDial } from "@/components/admin/admin-dial";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { navFor } from "@/components/admin/nav-config";
import { getSessionProfile, requireStaff, requireUser } from "@/lib/auth/roles";
import { signOut } from "@/app/login/actions";

// Acceso: staff activo (todo rol salvo Paciente). Cada sección se protege además en su
// propia página con requirePermission.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  await requireStaff();
  const profile = await getSessionProfile();

  // Entrada secuencial (solo al montar el layout, o sea tras el login): sidebar,
  // marca, ítems del menú uno por uno, y por último el contenido.
  const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;
  // Menú según los permisos del rol (las páginas y acciones también los exigen).
  const groups = profile && profile.active ? navFor(profile.role) : [];

  return (
    <div className="admin-theme flex min-h-dvh flex-col md:flex-row">
      <AdminSidebar email={user.email} groups={groups} signOut={signOut} />
      <MobileTableLabels />
      <AdminDial email={user.email} groups={groups} signOut={signOut} />
      <main style={d(0.45)} className="tgg-rise min-w-0 flex-1 p-4 md:p-6">
        {children}
      </main>
    </div>
  );
}
