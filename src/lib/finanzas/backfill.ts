import { buildOrderIncome, todayAR, type MovementRow } from "./ledger";
import { formatOrderNumber } from "@/lib/paciente/orders";

// Pedidos cobrados antes del módulo contable: arma sus ingresos de caja. Lógica pura; el script la usa con --apply.
export type BackfillOrder = {
  id: string;
  order_number: number;
  member_id: string;
  member_name: string;
  province: string | null;
  status: string;
  total: number;
  delivery: string | null;
  proof_file: string | null;
  submitted_at: string | null;
};

const PAID = new Set(["pago_verificado", "preparado", "en_camino", "entregado"]);

/** Un ingreso por pedido pagado que todavía no tiene movimiento. Medio: transferencia si hay comprobante, si no efectivo en sede. */
export function planBackfill(orders: readonly BackfillOrder[], alreadyIn: ReadonlySet<string>, o: { accountId: string; categoryId: string; accountingAccountId: string | null; userId: string }): MovementRow[] {
  return orders
    .filter((x) => PAID.has(x.status) && !alreadyIn.has(x.id))
    .map((x) =>
      buildOrderIncome({
        orderId: x.id,
        orderNumber: formatOrderNumber(x.order_number),
        memberId: x.member_id,
        memberName: x.member_name,
        total: Number(x.total),
        accountId: o.accountId,
        method: x.proof_file ? "transferencia" : "efectivo",
        delivery: x.delivery === "envio" ? "envio" : "retiro",
        occurredOn: x.submitted_at ? todayAR(new Date(x.submitted_at)) : todayAR(),
        receivedBy: o.userId,
        province: x.province,
        locality: null,
        categoryId: o.categoryId,
        accountingAccountId: o.accountingAccountId,
      }),
    );
}
