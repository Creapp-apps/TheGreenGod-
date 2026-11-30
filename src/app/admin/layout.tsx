import { LogOut } from "lucide-react";
import { SidebarNav, type NavItem } from "@/components/admin/sidebar-nav";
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
  const nav: NavItem[] = [
    { href: "/admin", label: "Panorama", icon: "panorama" },
    { href: "/admin/leads", label: "Bandeja", icon: "bandeja", badge: "bandeja" },
    { href: "/admin/socios", label: "Socios", icon: "socios" },
    { href: "/admin/medicos", label: "Médicos", icon: "medicos" },
    { href: "/admin/turnos", label: "Turnos", icon: "turnos", badge: "turnos" },
    { href: "/admin/expedientes", label: "Expedientes", icon: "expedientes", badge: "expedientes" },
    // Solo admin: la página también lo exige con requireRole("admin").
    ...(hasRole(profile, "admin") ? [{ href: "/admin/ajustes", label: "Ajustes", icon: "ajustes" } as NavItem] : []),
  ];

  return (
    <div className="admin-theme flex min-h-dvh flex-col md:flex-row">
      <aside
        style={d(0)}
        className="tgg-slide-x flex items-center justify-between gap-4 border-b border-pub-line-dark bg-pub-night p-4 text-pub-on-night md:w-56 md:flex-col md:items-stretch md:justify-start md:border-r md:border-b-0"
      >
        <div style={d(0.2)} className="tgg-rise">
          <p className="text-sm font-semibold">The Green God</p>
          <p className="truncate text-xs text-pub-on-night-dim">{user.email}</p>
        </div>
        <SidebarNav items={nav} />
        <form action={signOut} style={d(0.7)} className="tgg-rise md:mt-auto">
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
