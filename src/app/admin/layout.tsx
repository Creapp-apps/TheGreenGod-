import { LogOut } from "lucide-react";
import { SidebarNav, type NavGroup, type NavItem } from "@/components/admin/sidebar-nav";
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
          { label: "Sistema", items: [{ href: "/admin/ajustes", label: "Ajustes", icon: "ajustes" } as NavItem] },
        ]
      : []),
  ];

  return (
    <div className="admin-theme flex min-h-dvh flex-col md:flex-row">
      <aside
        style={d(0)}
        className="tgg-slide-x flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-pub-line-dark bg-pub-night p-4 text-pub-on-night md:sticky md:top-3 md:m-3 md:max-h-[calc(100dvh-1.5rem)] md:w-60 md:flex-col md:items-stretch md:justify-start md:self-start md:overflow-y-auto md:rounded-2xl md:border md:shadow-lg md:shadow-black/20"
      >
        <div style={d(0.2)} className="tgg-rise">
          <p className="text-sm font-semibold">The Green God</p>
          <p className="truncate text-xs text-pub-on-night-dim">{user.email}</p>
        </div>
        <SidebarNav groups={groups} />
        <form action={signOut} style={d(0.7)} className="tgg-rise md:mt-3 md:border-t md:border-pub-line-dark md:pt-2">
          <button
            type="submit"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-pub-on-night-dim hover:bg-pub-night-2 hover:text-pub-lime"
          >
            <LogOut className="size-4" />
            Cerrar sesión
          </button>
        </form>
      </aside>
      <main style={d(0.45)} className="tgg-rise min-w-0 flex-1 p-4 md:p-6">
        {children}
      </main>
    </div>
  );
}
