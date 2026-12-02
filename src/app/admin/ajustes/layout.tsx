import { requireRole } from "@/lib/auth/roles";
import { AjustesNav } from "@/components/admin/ajustes/ajustes-nav";

// Ajustes es solo admin. Menú lateral con las secciones agrupadas.
export default async function AjustesLayout({ children }: { children: React.ReactNode }) {
  await requireRole("admin");
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Ajustes</h1>
      <div className="flex flex-col gap-6 md:flex-row">
        <AjustesNav />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
