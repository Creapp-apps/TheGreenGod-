// Plan de cuentas borrador del módulo contable (lo ajusta el estudio contable) y cajas sugeridas. Sin base de datos.

export type AccountingKind = "ingreso" | "egreso" | "otro";
export type PlanAccount = { code: string; name: string; kind: AccountingKind };

export const DEFAULT_PLAN: readonly PlanAccount[] = [
  { code: "4.1.01", name: "Cuotas de socios", kind: "ingreso" },
  { code: "4.1.02", name: "Canon de ingreso", kind: "ingreso" },
  { code: "4.1.03", name: "Dispensa (pedidos)", kind: "ingreso" },
  { code: "4.1.04", name: "Donaciones", kind: "ingreso" },
  { code: "4.1.99", name: "Otros ingresos", kind: "ingreso" },
  { code: "5.1.01", name: "Insumos de cultivo", kind: "egreso" },
  { code: "5.1.02", name: "Alquiler", kind: "egreso" },
  { code: "5.1.03", name: "Servicios", kind: "egreso" },
  { code: "5.1.04", name: "Honorarios profesionales", kind: "egreso" },
  { code: "5.1.05", name: "Sueldos y cargas sociales", kind: "egreso" },
  { code: "5.1.06", name: "Impuestos y tasas", kind: "egreso" },
  { code: "5.1.07", name: "Gastos bancarios y comisiones", kind: "egreso" },
  { code: "5.1.08", name: "Logística y envíos", kind: "egreso" },
  { code: "5.1.99", name: "Otros egresos", kind: "egreso" },
  { code: "9.01", name: "Devoluciones", kind: "otro" },
  { code: "9.02", name: "Ajustes", kind: "otro" },
];

/** Imputación por defecto de cada categoría de caja (por nombre). */
export const CATEGORY_ACCOUNTING: Record<string, { kind: "ingreso" | "egreso"; code: string }> = {
  "Cuotas de socios": { kind: "ingreso", code: "4.1.01" },
  "Alta de socio": { kind: "ingreso", code: "4.1.02" },
  "Pedidos (dispensa)": { kind: "ingreso", code: "4.1.03" },
  Donaciones: { kind: "ingreso", code: "4.1.04" },
  "Otros ingresos": { kind: "ingreso", code: "4.1.99" },
  "Ajuste (+)": { kind: "ingreso", code: "9.02" },
  Insumos: { kind: "egreso", code: "5.1.01" },
  Alquiler: { kind: "egreso", code: "5.1.02" },
  Servicios: { kind: "egreso", code: "5.1.03" },
  Honorarios: { kind: "egreso", code: "5.1.04" },
  Devoluciones: { kind: "egreso", code: "9.01" },
  "Otros egresos": { kind: "egreso", code: "5.1.99" },
  "Ajuste (−)": { kind: "egreso", code: "9.02" },
};

export const accountingCodeFor = (kind: "ingreso" | "egreso", categoryName: string): string | null => {
  const m = CATEGORY_ACCOUNTING[categoryName];
  return m && m.kind === kind ? m.code : null;
};

export type SuggestedAccount = { name: string; kind: "efectivo" | "banco" | "mercadopago"; channel: "digital" | "sede"; institution: string | null };

/** Cajas que conviene tener para cobrar por todos los medios del negocio. */
export const SUGGESTED_ACCOUNTS: readonly SuggestedAccount[] = [
  { name: "Efectivo", kind: "efectivo", channel: "sede", institution: null },
  { name: "BBVA", kind: "banco", channel: "digital", institution: "BBVA" },
  { name: "MercadoPago digital", kind: "mercadopago", channel: "digital", institution: "MercadoPago" },
  { name: "MercadoPago sede", kind: "mercadopago", channel: "sede", institution: "MercadoPago" },
];
