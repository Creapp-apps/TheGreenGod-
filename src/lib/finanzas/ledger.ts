import { parseAmount } from "./rules";

// Reglas puras del libro contable: cómo un cobro se vuelve un movimiento de caja. Sin base de datos.

export type PaymentMethod = "transferencia" | "efectivo" | "mercadopago_qr" | "otro";
export type Channel = "digital" | "sede";
export type DeliveryMode = "envio" | "retiro";
export type SourceType = "pedido" | "cuota" | "canon" | "donacion" | "compra" | "manual" | "extracto" | "reversa";

export const PAYMENT_METHODS: readonly PaymentMethod[] = ["transferencia", "efectivo", "mercadopago_qr", "otro"];
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  transferencia: "Transferencia",
  efectivo: "Efectivo",
  mercadopago_qr: "MercadoPago (QR / posnet)",
  otro: "Otro",
};

/** Fila lista para insertar en finance_movements (las columnas de 0021 más las de 0101). */
export type MovementRow = {
  account_id: string;
  kind: "ingreso" | "egreso";
  amount: number;
  category_id: string | null;
  occurred_on: string;
  description: string | null;
  member_id: string | null;
  created_by: string | null;
  source_type: SourceType;
  source_id: string | null;
  payment_method: PaymentMethod | null;
  delivery_mode: DeliveryMode | null;
  received_by: string | null;
  channel: Channel | null;
  province: string | null;
  locality: string | null;
  accounting_account_id: string | null;
};

/** Fecha de hoy (yyyy-mm-dd) en Argentina: el día contable no depende de la hora del servidor. */
export const todayAR = (now: Date = new Date()): string => now.toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

/** Lo que entra por transferencia anticipada es «digital»; lo cobrado presencialmente es «sede». */
export const channelFor = (method: PaymentMethod): Channel => (method === "transferencia" ? "digital" : "sede");

/**
 * Medios válidos para cobrar un pedido: el envío siempre se paga por adelantado; el retiro con comprobante es
 * transferencia (por confianza o regularidad); el retiro sin comprobante se cobra en la sede.
 */
export function methodsFor(delivery: DeliveryMode, hasProof: boolean): PaymentMethod[] {
  if (delivery === "envio" || hasProof) return ["transferencia"];
  return ["efectivo", "mercadopago_qr", "otro"];
}

const TOLERANCE = 0.005;

/** Compara el monto que leyó la revisión del comprobante con el total del pedido. */
export function proofAmountDiff(total: number, proofAmount: string | undefined): { status: "coincide" | "difiere" | "sin_dato"; diff?: number } {
  const read = parseAmount(proofAmount);
  if (read === null) return { status: "sin_dato" };
  const diff = Math.round((total - read) * 100) / 100;
  if (Math.abs(diff) <= total * TOLERANCE) return { status: "coincide" };
  return { status: "difiere", diff };
}

export type OrderIncomeInput = {
  orderId: string;
  orderNumber: string;
  memberId: string;
  memberName: string;
  total: number;
  accountId: string;
  method: PaymentMethod;
  delivery: DeliveryMode;
  occurredOn: string;
  receivedBy: string;
  province: string | null;
  locality: string | null;
  categoryId: string;
  accountingAccountId: string | null;
};

/** Ingreso de caja por el cobro de un pedido. `source_id` = id del pedido: el índice único evita cobrarlo dos veces. */
export function buildOrderIncome(i: OrderIncomeInput): MovementRow {
  return {
    account_id: i.accountId,
    kind: "ingreso",
    amount: i.total,
    category_id: i.categoryId,
    occurred_on: i.occurredOn,
    description: `Pedido ${i.orderNumber} — ${i.memberName}`.slice(0, 300),
    member_id: i.memberId,
    created_by: i.receivedBy,
    source_type: "pedido",
    source_id: i.orderId,
    payment_method: i.method,
    delivery_mode: i.delivery,
    received_by: i.receivedBy,
    channel: channelFor(i.method),
    province: i.province,
    locality: i.locality,
    accounting_account_id: i.accountingAccountId,
  };
}

/** Los movimientos no se borran: devolver un cobro es un egreso del mismo monto que apunta al original. */
export function buildReversal(
  original: { id: string; account_id: string; amount: number; member_id: string | null; description: string | null; source_id: string | null },
  occurredOn: string,
  categoryId: string,
  createdBy: string,
): MovementRow {
  return {
    account_id: original.account_id,
    kind: "egreso",
    amount: original.amount,
    category_id: categoryId,
    occurred_on: occurredOn,
    description: `Devolución — ${original.description ?? "cobro"}`.slice(0, 300),
    member_id: original.member_id,
    created_by: createdBy,
    source_type: "reversa",
    source_id: original.id,
    payment_method: null,
    delivery_mode: null,
    received_by: createdBy,
    channel: null,
    province: null,
    locality: null,
    accounting_account_id: null,
  };
}

export type OriginContext = { cuotaMovementIds: ReadonlySet<string>; compraMovementIds: ReadonlySet<string> };

/**
 * Origen de un movimiento para los reportes. Los movimientos nuevos traen `source_type`; los de antes del módulo
 * (cuotas y compras por RPC, canon de alta) se reconocen por la tabla que los enlaza o por su categoría.
 * «transferencia» = pasaje entre cajas propias: no cuenta como ingreso ni egreso.
 */
export function classifyOrigin(
  m: { id: string; source_type: SourceType | null; transfer_group_id: string | null; category_name: string | null },
  ctx: OriginContext,
): SourceType | "transferencia" {
  if (m.transfer_group_id) return "transferencia";
  if (m.source_type) return m.source_type;
  if (ctx.cuotaMovementIds.has(m.id)) return "cuota";
  if (ctx.compraMovementIds.has(m.id)) return "compra";
  if (m.category_name === "Alta de socio") return "canon";
  return "manual";
}
