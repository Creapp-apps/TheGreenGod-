import "server-only";
import { z } from "zod";
import { defineTool, ToolDenied } from "../registry";
import { doctorScope } from "./common";

const ESTADOS = ["nuevo", "datos_mi_argentina", "vinculacion", "consulta", "cargado", "consentimiento", "en_evaluacion", "aprobado", "vencido", "rechazado"] as const;

type Caso = {
  id: string;
  contact_id: string;
  doctor_id: string | null;
  status: string;
  codigo_vinculacion: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  expires_at: string | null;
  rejection_reason: string | null;
  notes: string | null;
};

const shape = (c: Caso, paciente: string | null, medico: string | null) => ({
  id: c.id,
  paciente,
  medico,
  estado: c.status,
  codigo_vinculacion: c.codigo_vinculacion,
  enviado: c.submitted_at,
  aprobado: c.approved_at,
  vence: c.expires_at,
});

export const expedientesListar = defineTool({
  name: "expedientes_listar",
  description:
    "Lista los expedientes REPROCANN con paciente, médico, estado (nuevo, datos_mi_argentina, vinculacion, consulta, cargado, consentimiento, en_evaluacion, aprobado, vencido, rechazado), código de vinculación y fechas de envío, aprobación y vencimiento. El médico solo ve los suyos.",
  input: z.object({ estado: z.string().max(30).optional(), limite: z.number().int().min(1).max(50).optional() }),
  permissions: ["expedientes.todos", "expedientes.propios"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const mine = doctorScope(ctx, "expedientes");
    let q = ctx.db.from("reprocann_cases").select("*");
    if (mine) q = q.eq("doctor_id", mine);
    if (i.estado && (ESTADOS as readonly string[]).includes(i.estado)) q = q.eq("status", i.estado);
    const { data } = await q.order("updated_at", { ascending: false }).limit(i.limite ?? 50);
    const cases = (Array.isArray(data) ? data : []) as Caso[];
    const [cons, docs] = await Promise.all([ctx.db.from("contacts").select("id,display_name").in("id", cases.map((c) => c.contact_id)), ctx.db.from("doctors").select("id,full_name")]);
    const cn = new Map(((cons.data ?? []) as { id: string; display_name: string | null }[]).map((c) => [c.id, c.display_name]));
    const dn = new Map(((docs.data ?? []) as { id: string; full_name: string }[]).map((d) => [d.id, d.full_name]));
    const rows = cases.map((c) => shape(c, cn.get(c.contact_id) ?? null, dn.get(c.doctor_id ?? "") ?? null));
    return { data: rows, rowCount: rows.length };
  },
});

export const expedienteDetalle = defineTool({
  name: "expediente_detalle",
  description: "Detalle de un expediente REPROCANN: estado, código de vinculación, fechas, motivo de rechazo y notas.",
  input: z.object({ id: z.string().uuid() }),
  permissions: ["expedientes.todos", "expedientes.propios"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const mine = doctorScope(ctx, "expedientes");
    const { data } = await ctx.db.from("reprocann_cases").select("*").eq("id", i.id).maybeSingle();
    const c = data as Caso | null;
    if (!c || (mine && c.doctor_id !== mine)) throw new ToolDenied();
    const [con, doc] = await Promise.all([
      ctx.db.from("contacts").select("display_name").eq("id", c.contact_id).maybeSingle(),
      c.doctor_id ? ctx.db.from("doctors").select("full_name").eq("id", c.doctor_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    return {
      data: { ...shape(c, (con.data as { display_name?: string } | null)?.display_name ?? null, (doc.data as { full_name?: string } | null)?.full_name ?? null), motivo_rechazo: c.rejection_reason, notas: c.notes },
      rowCount: 1,
    };
  },
});
