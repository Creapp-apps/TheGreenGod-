import { requirePermission } from "@/lib/auth/roles";
import { OrdersBoard } from "@/components/admin/pedidos/orders-board";
import { cuentasParaCobro, listPedidos } from "./actions";

export const dynamic = "force-dynamic";

export default async function PedidosPage() {
  await requirePermission("pedidos");
  const [orders, cobro] = await Promise.all([listPedidos(), cuentasParaCobro()]);
  return <OrdersBoard orders={orders} accounts={cobro.accounts} lastAccountId={cobro.lastAccountId} />;
}
