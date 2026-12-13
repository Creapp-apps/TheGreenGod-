import "server-only";
import { z } from "zod";
import { defineTool } from "../registry";
import { matches, rangeCheck, rangeShape, RANGE_MESSAGE } from "./common";

export const catalogoListar = defineTool({
  name: "catalogo_listar",
  description: "Variedades del catálogo con tipo, THC, CBD y si están publicadas o no disponibles. Se puede buscar por nombre.",
  input: z.object({ q: z.string().max(80).optional(), limite: z.number().int().min(1).max(50).optional() }),
  permissions: ["catalogo"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const { data } = await ctx.db.from("strains").select("*").order("sort_order", { ascending: true }).limit(500);
    const rows = ((Array.isArray(data) ? data : []) as { id: string; name: string; type: string; thc_pct: number | null; cbd_pct: number | null; published: boolean; unavailable: boolean }[])
      .filter((s) => matches(i.q, s.name))
      .slice(0, i.limite ?? 50)
      .map((s) => ({ id: s.id, nombre: s.name, tipo: s.type, thc: s.thc_pct, cbd: s.cbd_pct, publicada: s.published, no_disponible: s.unavailable }));
    return { data: rows, rowCount: rows.length };
  },
});

export const dispensarioMovimientos = defineTool({
  name: "dispensario_movimientos",
  description: "Entregas del dispensario en un rango de fechas (hasta 92 días): ticket, fecha, socio, producto o variedad, cantidad y si fue anulada. No incluye el DNI del socio.",
  input: z.object({ ...rangeShape }).refine(rangeCheck, RANGE_MESSAGE),
  permissions: ["dispensario"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const { data } = await ctx.db.from("dispensations").select("*").gte("dispensed_at", `${i.desde}T00:00:00.000Z`).lte("dispensed_at", `${i.hasta}T23:59:59.999Z`).order("dispensed_at", { ascending: false }).limit(500);
    const rows = ((Array.isArray(data) ? data : []) as { ticket_number: number | null; dispensed_at: string; member_name: string | null; product: string | null; strain_name: string | null; quantity: number | null; unit: string | null; voided_at: string | null }[]).map((d) => ({
      ticket: d.ticket_number,
      fecha: d.dispensed_at,
      socio: d.member_name,
      producto: d.strain_name ?? d.product,
      cantidad: d.quantity,
      unidad: d.unit,
      anulada: !!d.voided_at,
    }));
    return { data: rows, rowCount: rows.length };
  },
});
