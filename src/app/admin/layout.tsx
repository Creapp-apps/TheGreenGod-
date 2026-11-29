import Link from "next/link";
import { CalendarDays, ClipboardList, FileCheck, Inbox, LogOut, Stethoscope, Users } from "lucide-react";
import { requireUser } from "@/lib/auth/roles";
import { signOut } from "@/app/login/actions";

// Acceso: cualquier usuario autenticado (admin o agente). Las secciones
// solo-admin se protegen en su propia página con requireRole("admin").
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="flex items-center justify-between gap-4 border-b border-neutral-200 p-4 md:w-56 md:flex-col md:items-stretch md:justify-start md:border-r md:border-b-0">
        <div>
          <p className="text-sm font-semibold">The Green God</p>
          <p className="truncate text-xs text-neutral-500">{user.email}</p>
        </div>
        <nav className="flex gap-1 md:mt-4 md:flex-col">
          <Link
            href="/admin/leads"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100"
          >
            <Inbox className="size-4" />
            Bandeja
          </Link>
          <Link
            href="/admin/leads-lista"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100"
          >
            <ClipboardList className="size-4" />
            Leads
          </Link>
          <Link
            href="/admin/socios"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100"
          >
            <Users className="size-4" />
            Socios
          </Link>
          <Link
            href="/admin/medicos"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100"
          >
            <Stethoscope className="size-4" />
            Médicos
          </Link>
          <Link
            href="/admin/turnos"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100"
          >
            <CalendarDays className="size-4" />
            Turnos
          </Link>
          <Link
            href="/admin/expedientes"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-neutral-100"
          >
            <FileCheck className="size-4" />
            Expedientes
          </Link>
        </nav>
        <form action={signOut} className="md:mt-auto">
          <button
            type="submit"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-100"
          >
            <LogOut className="size-4" />
            Cerrar sesión
          </button>
        </form>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
    </div>
  );
}
