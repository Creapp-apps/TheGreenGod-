import "server-only";
import { z } from "zod";
import { defineTool, ToolDenied, type ToolCtx } from "../registry";
import { contactScope, fullName } from "./common";

type MemberLite = { id: string; contact_id: string | null; first_name: string | null; last_name: string | null };

/** El socio, solo si la persona puede ver su historia: Presidencia cualquiera; el Médico, solo sus pacientes. */
async function memberFor(ctx: ToolCtx, id: string): Promise<MemberLite> {
  const scope = await contactScope(ctx, "socios");
  const { data } = await ctx.db.from("members").select("id,contact_id,first_name,last_name").eq("id", id).maybeSingle();
  const m = data as MemberLite | null;
  if (!m || (scope && !(m.contact_id && scope.has(m.contact_id)))) throw new ToolDenied();
  return m;
}

export const clinicaAdmision = defineTool({
  name: "clinica_admision",
  description:
    "Admisión clínica de un socio: diagnóstico, medicación, línea de base de dolor y calidad de vida y notas. Contiene datos de salud: usala solo si hace falta. El médico solo accede a sus pacientes.",
  input: z.object({ socio_id: z.string().uuid() }),
  permissions: ["clinica.leer"],
  kind: "lectura",
  health: true,
  async handler(ctx, i) {
    const m = await memberFor(ctx, i.socio_id);
    const { data } = await ctx.db.from("clinical_admissions").select("id,diagnosis,medications,baseline_qol,baseline_pain_avg,baseline_pain_worst,notes,updated_at").eq("member_id", m.id).maybeSingle();
    const a = data as { diagnosis: string | null; medications: string | null; baseline_qol: number | null; baseline_pain_avg: number | null; baseline_pain_worst: number | null; notes: string | null; updated_at: string | null } | null;
    return {
      data: {
        socio: fullName(m),
        admision: a
          ? { diagnostico: a.diagnosis, medicacion: a.medications, calidad_de_vida_base: a.baseline_qol, dolor_promedio_base: a.baseline_pain_avg, dolor_maximo_base: a.baseline_pain_worst, notas: a.notes, actualizada: a.updated_at }
          : null,
        diagnostico: a?.diagnosis ?? null,
      },
      rowCount: a ? 1 : 0,
    };
  },
});

type Evo = { id: string; evolved_on: string; title: string | null; notes: string | null; eva_score: number | null; improvement_percent: number | null; adverse_effects: string | null; next_follow_up_on: string | null; doctor_id: string | null };

export const clinicaEvoluciones = defineTool({
  name: "clinica_evoluciones",
  description:
    "Evoluciones clínicas de un socio, las más nuevas primero (hasta 50): fecha, título, notas, EVA, mejoría, efectos adversos y próximo control. No incluye adjuntos ni el historial de ediciones. Contiene datos de salud.",
  input: z.object({ socio_id: z.string().uuid(), limite: z.number().int().min(1).max(50).optional() }),
  permissions: ["clinica.leer"],
  kind: "lectura",
  health: true,
  async handler(ctx, i) {
    const m = await memberFor(ctx, i.socio_id);
    const { data } = await ctx.db.from("clinical_evolutions").select("*").eq("member_id", m.id).order("evolved_on", { ascending: false }).limit(i.limite ?? 50);
    const rows = ((Array.isArray(data) ? data : []) as Evo[]).map((e) => ({
      id: e.id,
      fecha: e.evolved_on,
      titulo: e.title,
      notas: e.notes,
      eva: e.eva_score,
      mejoria_pct: e.improvement_percent,
      efectos_adversos: e.adverse_effects,
      proximo_control: e.next_follow_up_on,
    }));
    return { data: rows, rowCount: rows.length };
  },
});
