import { AdminSidebar } from "@/components/admin/admin-sidebar";
import type { NavGroup, NavItem } from "@/components/admin/sidebar-nav";
import { getSessionProfile, hasRole, requireUser } from "@/lib/auth/roles";
import { signOut } from "@/app/login/actions";

// Acceso: cualquier usuario autenticado (admin o agente). Las secciones
// solo-admin se protegen en su propia página con requireRole("admin").
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const profile = await getSessionProfile();

  // Entrada secuencial (solo al montar el layout, o sea tras el login): sidebar,
  // marca, ítems del menú uno por uno, y por último el contenido.
  const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;
  const isAdmin = hasRole(profile, "admin");
  const groups: NavGroup[] = [
    { label: "General", items: [{ href: "/admin", label: "Panorama", icon: "panorama" }] },
    {
      label: "Atención",
      items: [
        { href: "/admin/leads", label: "Bandeja", icon: "bandeja", badge: "bandeja" },
        { href: "/admin/turnos", label: "Turnos", icon: "turnos", badge: "turnos" },
        { href: "/admin/medicos", label: "Médicos", icon: "medicos" },
      ],
    },
    {
      label: "Club",
      items: [
        { href: "/admin/socios", label: "Socios", icon: "socios" },
        { href: "/admin/expedientes", label: "Expedientes", icon: "expedientes", badge: "expedientes" },
        { href: "/admin/dispensario", label: "Dispensario", icon: "dispensario" },
        { href: "/admin/catalogo", label: "Catálogo", icon: "catalogo" },
      ],
    },
    // Solo admin: las páginas también lo exigen con requireRole("admin").
    ...(isAdmin
      ? [
          {
            label: "Finanzas",
            items: [
              { href: "/admin/finanzas", label: "Caja", icon: "caja" },
              { href: "/admin/finanzas/cuotas", label: "Cuotas", icon: "cuotas" },
              { href: "/admin/finanzas/insumos", label: "Insumos", icon: "insumos" },
              { href: "/admin/finanzas/compras", label: "Compras", icon: "compras" },
            ] as NavItem[],
          },
          { label: "Sistema", items: [{ href: "/admin/ajustes", label: "Ajustes", icon: "ajustes", badge: "documentos" } as NavItem] },
        ]
      : []),
  ];

  return (
    <div className="admin-theme flex min-h-dvh flex-col md:flex-row">
      <AdminSidebar email={user.email} groups={groups} signOut={signOut} />
      <main style={d(0.45)} className="tgg-rise min-w-0 flex-1 p-4 md:p-6">
        {children}
      </main>
    </div>
  );
}
