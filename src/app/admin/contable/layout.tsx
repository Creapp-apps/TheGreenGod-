import { requirePermission } from "@/lib/auth/roles";

// Módulo contable: Presidente, Administración y Tesorería. Aparte de /admin/finanzas (Caja, Cuotas, Insumos),
// que sigue siendo solo de Presidente y Tesorería.
export default async function ContableLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("contabilidad");
  return <>{children}</>;
}
