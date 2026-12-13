import "server-only";
import { z } from "zod";
import { defineTool, ToolDenied } from "../registry";

type Card = { id: string; lead_id: string; member_id: string | null; step: string; step_changed_at: string; due_at: string | null; notes: string | null; terms_accepted_at: string | null };
type Lead = {
  id: string;
  contact_id: string | null;
  dni: string | null;
  edad: number | null;
  domicilio: string | null;
  localidad: string | null;
  provincia: string | null;
  medico_tratante: string | null;
  medico_matricula: string | null;
  diagnostico: string | null;
  codigo_vinculacion: string | null;
  dj_firmada_at: string | null;
};
type Contact = { id: string; display_name: string | null; phone: string | null; email: string | null };

export const incorporacionTablero = defineTool({
  name: "incorporacion_tablero",
  description:
    "Tablero de Incorporación de socios: cuántas solicitudes hay en cada paso (en_proceso, en_revision_medica, reprocann_tramite, activa, descartada) y las tarjetas más recientes con nombre, DNI, teléfono, paso y vencimiento.",
  input: z.object({ paso: z.enum(["en_proceso", "en_revision_medica", "reprocann_tramite", "activa", "descartada"]).optional(), limite: z.number().int().min(1).max(50).optional() }),
  permissions: ["socios.editar"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const { data } = await ctx.db.from("member_onboarding").select("*").order("step_changed_at", { ascending: false }).limit(500);
    const cards = (Array.isArray(data) ? data : []) as Card[];
    const resumen: Record<string, number> = {};
    for (const c of cards) resumen[c.step] = (resumen[c.step] ?? 0) + 1;
    const shown = cards.filter((c) => !i.paso || c.step === i.paso).slice(0, i.limite ?? 50);
    const { data: leads } = await ctx.db.from("leads").select("id,contact_id,dni").in("id", shown.map((c) => c.lead_id));
    const ls = new Map(((leads ?? []) as Lead[]).map((l) => [l.id, l]));
    const { data: cons } = await ctx.db.from("contacts").select("id,display_name,phone").in("id", [...ls.values()].map((l) => l.contact_id).filter((x): x is string => !!x));
    const cs = new Map(((cons ?? []) as Contact[]).map((c) => [c.id, c]));
    const tarjetas = shown.map((c) => {
      const l = ls.get(c.lead_id);
      const k = cs.get(l?.contact_id ?? "");
      return { id: c.id, paso: c.step, desde: c.step_changed_at, vence: c.due_at, nombre: k?.display_name ?? null, dni: l?.dni ?? null, telefono: k?.phone ?? null };
    });
    return { data: { resumen, tarjetas }, rowCount: tarjetas.length };
  },
});

export const incorporacionTarjeta = defineTool({
  name: "incorporacion_tarjeta",
  description:
    "Todos los datos que la persona cargó en su solicitud de asociación (web o bot): nombre, DNI, fecha de nacimiento, edad, teléfono, email, código de vinculación, domicilio, médico tratante, matrícula, diagnóstico, si firmó la declaración jurada y si adjuntó el consentimiento informado. Contiene datos personales y de salud.",
  input: z.object({ id: z.string().uuid() }),
  permissions: ["socios.editar"],
  kind: "lectura",
  health: true,
  async handler(ctx, i) {
    const { data } = await ctx.db.from("member_onboarding").select("*").eq("id", i.id).maybeSingle();
    const c = data as Card | null;
    if (!c) throw new ToolDenied();
    const { data: ld } = await ctx.db.from("leads").select("*").eq("id", c.lead_id).maybeSingle();
    const l = ld as Lead | null;
    const { data: cd } = l?.contact_id ? await ctx.db.from("contacts").select("id,display_name,phone,email").eq("id", l.contact_id).maybeSingle() : { data: null };
    const k = cd as Contact | null;
    // Columnas de las migraciones 0081 y 0083: si todavía no existen la consulta falla y simplemente no se suman.
    const nac = await ctx.db.from("leads").select("fecha_nacimiento").eq("id", c.lead_id).maybeSingle();
    const doc = await ctx.db.from("leads").select("consentimiento_doc").eq("id", c.lead_id).maybeSingle();
    const nacimiento = (nac.data as { fecha_nacimiento?: string | null } | null)?.fecha_nacimiento ?? null;
    const consent = (doc.data as { consentimiento_doc?: string | null } | null)?.consentimiento_doc ?? null;
    return {
      data: {
        id: c.id,
        paso: c.step,
        desde: c.step_changed_at,
        vence: c.due_at,
        notas: c.notes,
        nombre: k?.display_name ?? null,
        dni: l?.dni ?? null,
        fecha_nacimiento: nacimiento,
        edad: l?.edad ?? null,
        telefono: k?.phone ?? null,
        email: k?.email ?? null,
        codigo_vinculacion: l?.codigo_vinculacion ?? null,
        domicilio: l?.domicilio ?? null,
        localidad: l?.localidad ?? null,
        provincia: l?.provincia ?? null,
        medico_tratante: l?.medico_tratante ?? null,
        matricula: l?.medico_matricula ?? null,
        diagnostico: l?.diagnostico ?? null,
        dj_firmada: !!l?.dj_firmada_at,
        consentimiento_adjunto: !!consent,
      },
      rowCount: 1,
    };
  },
});
