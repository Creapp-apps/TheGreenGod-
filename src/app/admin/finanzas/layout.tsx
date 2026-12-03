import { requirePermission } from "@/lib/auth/roles";

// Todo el módulo es solo admin (las acciones y RLS lo exigen también).
// Sin contenedor propio: así la cascada de entrada (.tgg-page) anima las secciones de cada página.
export default async function FinanzasLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("finanzas");
  return <>{children}</>;
}
