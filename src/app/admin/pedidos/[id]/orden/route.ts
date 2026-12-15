import { requirePermission } from "@/lib/auth/roles";
import { loadOrderPdf } from "@/lib/paciente/order-data";
import { formatOrderNumber } from "@/lib/paciente/orders";

// Orden de dispensa de un pedido, para el equipo. GET /admin/pedidos/:id/orden
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requirePermission("pedidos");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const r = await loadOrderPdf(tenantId, id);
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(r.bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="orden-${formatOrderNumber(r.number)}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
