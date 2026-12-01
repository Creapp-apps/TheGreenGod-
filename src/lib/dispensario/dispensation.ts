import { z } from "zod";

export const UNITS = ["g", "ml", "u"] as const;
export type Unit = (typeof UNITS)[number];
export const UNIT_LABEL: Record<Unit, string> = { g: "gramos", ml: "ml", u: "unidades" };
export const PRODUCTS = ["Flor", "Aceite", "Otro"] as const;

/** "000123" a partir del número correlativo. */
export function formatTicketNumber(n: number): string {
  return String(n).padStart(6, "0");
}

/** "12,5 g" / "30 ml" / "2 u" — sin ceros de más. */
export function formatQuantity(q: number, unit: Unit): string {
  const n = Number.isInteger(q) ? String(q) : q.toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
  return `${n} ${unit}`;
}

export const dispensationSchema = z
  .object({
    member_id: z.string().uuid("Elegí un socio."),
    strain_id: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().uuid().nullable()),
    /** Nombre del producto cuando no es una genética del catálogo. */
    custom_name: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : (v ?? null)), z.string().max(120).nullable()),
    product: z.enum(PRODUCTS).default("Flor"),
    quantity: z.preprocess(
      (v) => (typeof v === "string" ? Number(v.replace(",", ".")) : v),
      z.number("Ingresá la cantidad.").positive("La cantidad debe ser mayor a 0.").max(1000, "Cantidad demasiado alta."),
    ),
    unit: z.enum(UNITS).default("g"),
    notes: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : (v ?? null)), z.string().max(500).nullable()),
  })
  .refine((v) => v.strain_id || v.custom_name, { path: ["strain_id"], message: "Elegí una genética o indicá el producto." });

export type DispensationInput = z.input<typeof dispensationSchema>;

export type Dispensation = {
  id: string;
  ticket_number: number;
  member_id: string;
  member_name: string;
  member_dni: string;
  strain_id: string | null;
  strain_name: string;
  product: string;
  quantity: number;
  unit: Unit;
  notes: string | null;
  dispensed_at: string;
  dispensed_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
};

/** Suma lo dispensado (sin anuladas) por unidad. */
export function sumByUnit(rows: Pick<Dispensation, "quantity" | "unit" | "voided_at">[]): Partial<Record<Unit, number>> {
  const out: Partial<Record<Unit, number>> = {};
  for (const r of rows) {
    if (r.voided_at) continue;
    out[r.unit] = Math.round(((out[r.unit] ?? 0) + Number(r.quantity)) * 100) / 100;
  }
  return out;
}

export function formatTotals(t: Partial<Record<Unit, number>>): string {
  const parts = UNITS.filter((u) => t[u]).map((u) => formatQuantity(t[u]!, u));
  return parts.length ? parts.join(" · ") : "0";
}
