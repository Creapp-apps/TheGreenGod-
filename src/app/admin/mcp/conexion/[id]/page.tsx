import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth/roles";
import { ConnectScreen } from "@/components/admin/mcp/connect-screen";
import { CONSIDERACIONES, CONSIDERACIONES_VERSION } from "@/lib/mcp/consideraciones";
import { getConnection } from "@/lib/mcp/store";

export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { presidente: "Presidente", administracion: "Administración", tesoreria: "Tesorería", medico: "Médico" };

export default async function ConexionPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  const { id } = await params;
  const c = await getConnection(me.tenantId, id);
  // Solo la persona que la creó la ve; para el resto no existe.
  if (!c || c.user_id !== me.id) notFound();
  const expired = c.status === "pendiente" && Date.parse(c.pending_expires_at) < new Date().getTime();
  const state = c.status === "activa" ? "activa" : c.status === "pendiente" && !expired ? "pendiente" : "terminada";
  return <ConnectScreen connectionId={c.id} label={c.label} person={me.full_name ?? "Sin nombre"} roleLabel={ROLE_LABEL[me.role] ?? me.role} version={CONSIDERACIONES_VERSION} items={CONSIDERACIONES} state={state} />;
}
