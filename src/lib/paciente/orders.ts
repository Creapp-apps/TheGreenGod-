import { planIncluye, type Plan } from "./plans";
// Pedido de dispensa del paciente: carrito, precios y estados. Lógica pura: el servidor recalcula TODO desde el catálogo.

export const MIN_QTY = 0.5;
export const MAX_QTY_PER_LINE = 40;
export const MAX_LINES = 20;
/** Dispensa mínima por pedido, en pesos. */
export const MIN_ORDER_TOTAL = 200000;

export const ORDER_STATUSES = ["borrador", "pago_por_verificar", "pago_verificado", "preparado", "en_camino", "entregado", "rechazado"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  borrador: "Sin finalizar",
  pago_por_verificar: "Pago por verificar",
  pago_verificado: "Pago verificado",
  preparado: "Preparado",
  en_camino: "En camino",
  entregado: "Entregado",
  rechazado: "Rechazado",
};

const NEXT: Record<OrderStatus, readonly OrderStatus[]> = {
  borrador: [],
  pago_por_verificar: ["pago_verificado", "rechazado"],
  pago_verificado: ["preparado", "rechazado"],
  preparado: ["en_camino"],
  en_camino: ["entregado"],
  entregado: [],
  rechazado: [],
};
export const canTransition = (from: OrderStatus, to: OrderStatus): boolean => NEXT[from].includes(to);
export const nextStatuses = (from: OrderStatus): readonly OrderStatus[] => NEXT[from];

export type CartItem = { strainId: string; quantity: number };
export type CatalogEntry = { id: string; name: string; price: number | null };
export type PricedLine = { strainId: string; name: string; unitPrice: number; quantity: number; subtotal: number };
export type CartError = "vacio" | "demasiadas_lineas" | "cantidad_invalida" | "genetica_no_disponible" | "minimo_no_alcanzado" | "plan_incompleto" | "plan_no_disponible" | "una_sola_genetica";

const cents = (n: number) => Math.round(n * 100);

/** Cantidades en múltiplos de 0,5 g entre MIN_QTY y MAX_QTY_PER_LINE. */
export const validQuantity = (q: unknown): q is number => typeof q === "number" && Number.isFinite(q) && q >= MIN_QTY && q <= MAX_QTY_PER_LINE && Math.round(q * 2) === q * 2;

/** Junta repetidos, rechaza lo inválido y arma las líneas con el precio del CATÁLOGO (nunca el del navegador). */
export function priceCart(items: readonly CartItem[], catalog: readonly CatalogEntry[]): { ok: true; lines: PricedLine[]; total: number } | { ok: false; error: CartError } {
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: "vacio" };
  const merged = new Map<string, number>();
  for (const it of items) {
    if (!it || typeof it.strainId !== "string" || !validQuantity(it.quantity)) return { ok: false, error: "cantidad_invalida" };
    merged.set(it.strainId, (merged.get(it.strainId) ?? 0) + it.quantity);
  }
  if (merged.size > MAX_LINES) return { ok: false, error: "demasiadas_lineas" };
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const lines: PricedLine[] = [];
  let totalCents = 0;
  for (const [strainId, quantity] of merged) {
    const c = byId.get(strainId);
    if (!c || c.price == null || !(c.price > 0)) return { ok: false, error: "genetica_no_disponible" };
    if (quantity > MAX_QTY_PER_LINE) return { ok: false, error: "cantidad_invalida" };
    const subtotalCents = Math.round(cents(c.price) * quantity);
    totalCents += subtotalCents;
    lines.push({ strainId, name: c.name, unitPrice: c.price, quantity, subtotal: subtotalCents / 100 });
  }
  if (totalCents / 100 < MIN_ORDER_TOTAL) return { ok: false, error: "minimo_no_alcanzado" };
  return { ok: true, lines, total: totalCents / 100 };
}

export type PlanCatalogEntry = { id: string; name: string };

/**
 * Pedido por plan: la cuota la fija el plan (no hay precio por gramo) y los gramos tienen que completar el plan exactamente.
 * Las genéticas de un plan superior o que no están en el catálogo se rechazan.
 */
export function priceCartForPlan(
  items: readonly CartItem[],
  plan: Pick<Plan, "gramos" | "cuota" | "geneticas">,
  catalog: readonly PlanCatalogEntry[],
): { ok: true; lines: PricedLine[]; total: number } | { ok: false; error: CartError } {
  if (plan.cuota == null || !(plan.cuota > 0)) return { ok: false, error: "plan_no_disponible" };
  if (!Array.isArray(items) || items.length === 0) return { ok: false, error: "vacio" };
  const merged = new Map<string, number>();
  for (const it of items) {
    if (!it || typeof it.strainId !== "string" || !validQuantity(it.quantity)) return { ok: false, error: "cantidad_invalida" };
    merged.set(it.strainId, (merged.get(it.strainId) ?? 0) + it.quantity);
  }
  // Dispensa sin selector: UNA genética con todos los gramos del plan.
  if (merged.size > 1) return { ok: false, error: "una_sola_genetica" };
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const lines: PricedLine[] = [];
  let halfGrams = 0;
  for (const [strainId, quantity] of merged) {
    const c = byId.get(strainId);
    if (!c || !planIncluye(plan, strainId)) return { ok: false, error: "genetica_no_disponible" };
    if (quantity > MAX_QTY_PER_LINE) return { ok: false, error: "cantidad_invalida" };
    halfGrams += Math.round(quantity * 2);
    lines.push({ strainId, name: c.name, unitPrice: 0, quantity, subtotal: 0 });
  }
  if (halfGrams !== Math.round(plan.gramos * 2)) return { ok: false, error: "plan_incompleto" };
  return { ok: true, lines, total: plan.cuota };
}

/** Carrito de la dispensa sin selector: una genética con EXACTAMENTE los gramos del plan (los pone el servidor). */
export const planCart = (strainId: string, plan: Pick<Plan, "gramos">): CartItem[] => [{ strainId, quantity: plan.gramos }];

const ARS = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
export const formatMoney = (n: number): string => `$${ARS.format(n)}`;
export const formatGrams = (q: number): string => `${ARS.format(q)} g`;
export const formatOrderNumber = (n: number): string => `P-${String(n).padStart(6, "0")}`;
