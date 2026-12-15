import { requirePermission } from "@/lib/auth/roles";
import { OrdersBoard } from "@/components/admin/pedidos/orders-board";
import { listPedidos } from "./actions";

export const dynamic = "force-dynamic";

export default async function PedidosPage() {
  await requirePermission("pedidos");
  return <OrdersBoard orders={await listPedidos()} />;
}
