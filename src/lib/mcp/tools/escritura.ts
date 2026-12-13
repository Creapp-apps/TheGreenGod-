import "server-only";
import { z } from "zod";
import { getClubTz } from "@/lib/time/zone";
import { createProposal, type ActionId } from "../proposals";
import { defineTool, ToolDenied, type ToolCtx } from "../registry";
import { doctorScope, fullName } from "./common";

// Herramientas de escritura: NO modifican nada. Cada una crea una propuesta pendiente que la persona aprueba o rechaza en
// el panel (sección MCP → Aprobaciones). El resumen lo arma el servidor con los datos reales, no el asistente.
const MENSAJES: Record<string, string> = {
  sin_permiso: "Tu rol no puede hacer esto.",
  argumentos: "Los datos de la propuesta no son válidos.",
  demasiadas_pendientes: "Hay demasiadas propuestas sin resolver: pedile a la persona que apruebe o rechace las pendientes.",
  error: "No pudimos guardar la propuesta.",
};

async function propose(ctx: ToolCtx, action: ActionId, args: unknown, summary: string) {
  const r = await createProposal({ tenantId: ctx.principal.tenantId, connectionId: ctx.principal.connectionId, userId: ctx.principal.profile.id, role: ctx.principal.profile.role, action, args, summary });
  if (!r.ok) return { data: { propuesta: null, mensaje: MENSAJES[r.error] }, rowCount: 0 };
  return {
    data: {
      propuesta: r.id,
      estado: "pendiente",
      resumen: summary,
      mensaje: "Propuesta enviada para aprobación en el panel (sección MCP → Aprobaciones). No se ejecutó nada todavía: vence en 10 minutos.",
    },
    rowCount: 1,
    proposalId: r.id,
  };
}

const PASOS: Record<string, string> = { en_proceso: "En proceso", en_revision_medica: "Revisión médica", reprocann_tramite: "Trámite REPROCANN", descartada: "Descartada" };

/** Nombres que llegan de afuera (WhatsApp, Instagram): sin caracteres de control ni de dirección, y cortos. */
export const cleanName = (s: string | null | undefined, fallback: string): string => {
  const t = (s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069«»]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return t || fallback;
};

async function cardName(ctx: ToolCtx, id: string): Promise<{ name: string; step: string }> {
  const { data } = await ctx.db.from("member_onboarding").select("id,lead_id,step").eq("id", id).maybeSingle();
  const c = data as { lead_id: string; step: string } | null;
  if (!c) throw new ToolDenied();
  const { data: ld } = await ctx.db.from("leads").select("contact_id").eq("id", c.lead_id).maybeSingle();
  const cid = (ld as { contact_id: string | null } | null)?.contact_id;
  const { data: cd } = cid ? await ctx.db.from("contacts").select("display_name").eq("id", cid).maybeSingle() : { data: null };
  return { name: cleanName((cd as { display_name: string | null } | null)?.display_name, "una persona"), step: c.step };
}

export const incorporacionMover = defineTool({
  name: "incorporacion_mover",
  description: "Propone pasar una solicitud de incorporación a otro paso (en_proceso, en_revision_medica, reprocann_tramite o descartada). No ejecuta: la persona lo aprueba en el panel. Convertir en socio no se puede por acá.",
  input: z.object({ id: z.string().uuid(), a: z.enum(["en_proceso", "en_revision_medica", "reprocann_tramite", "descartada"]), nota: z.string().max(500).optional() }),
  permissions: ["socios.editar"],
  kind: "escritura",
  health: false,
  async handler(ctx, i) {
    const c = await cardName(ctx, i.id);
    return propose(ctx, "incorporacion.mover", i, `Pasar a ${c.name} de «${PASOS[c.step] ?? c.step}» a «${PASOS[i.a]}»${i.nota ? " y REEMPLAZAR la nota de la solicitud por el texto de abajo" : ""}`);
  },
});

export const incorporacionNota = defineTool({
  name: "incorporacion_nota",
  description: "Propone reemplazar la nota de una solicitud de incorporación. No ejecuta: la persona lo aprueba en el panel.",
  input: z.object({ id: z.string().uuid(), nota: z.string().max(500) }),
  permissions: ["socios.editar"],
  kind: "escritura",
  health: false,
  async handler(ctx, i) {
    const c = await cardName(ctx, i.id);
    return propose(ctx, "incorporacion.nota", i, `REEMPLAZAR la nota de la solicitud de ${c.name} por el texto de abajo`);
  },
});

async function apptSummary(ctx: ToolCtx, id: string, verb: string): Promise<string> {
  const { data } = await ctx.db.from("appointments").select("id,doctor_id,contact_id,starts_at,status").eq("id", id).maybeSingle();
  const a = data as { doctor_id: string; contact_id: string | null; starts_at: string; status: string } | null;
  if (!a) throw new ToolDenied();
  const scope = doctorScope(ctx, "turnos");
  if (scope !== null && a.doctor_id !== scope) throw new ToolDenied();
  const { data: cd } = a.contact_id ? await ctx.db.from("contacts").select("display_name").eq("id", a.contact_id).maybeSingle() : { data: null };
  const { data: dd } = await ctx.db.from("doctors").select("*").eq("id", a.doctor_id).maybeSingle();
  const medico = cleanName((dd as { full_name: string | null } | null)?.full_name, "");
  const tz = await getClubTz(ctx.db);
  const when = new Intl.DateTimeFormat("es-AR", { timeZone: tz, dateStyle: "short", timeStyle: "short" }).format(new Date(a.starts_at));
  const quien = cleanName((cd as { display_name: string | null } | null)?.display_name, "un paciente");
  return `${verb} el turno de ${quien}${medico ? ` con ${medico}` : ""} del ${when} (hora del club), hoy «${a.status}»`;
}

const TURNO_INPUT = z.object({ id: z.string().uuid() });
export const turnoConfirmar = defineTool({
  name: "turno_confirmar",
  description: "Propone confirmar un turno (por ejemplo, tras verificar el pago). No ejecuta: la persona lo aprueba en el panel.",
  input: TURNO_INPUT,
  permissions: ["turnos.todos", "turnos.propios"],
  kind: "escritura",
  health: false,
  async handler(ctx, i) {
    return propose(ctx, "turno.confirmar", i, await apptSummary(ctx, i.id, "Confirmar"));
  },
});
export const turnoCancelar = defineTool({
  name: "turno_cancelar",
  description: "Propone cancelar un turno. No ejecuta: la persona lo aprueba en el panel.",
  input: TURNO_INPUT,
  permissions: ["turnos.todos", "turnos.propios"],
  kind: "escritura",
  health: false,
  async handler(ctx, i) {
    return propose(ctx, "turno.cancelar", i, await apptSummary(ctx, i.id, "Cancelar"));
  },
});

export const socioEstado = defineTool({
  name: "socio_estado",
  description: "Propone activar o desactivar a un socio (no lo borra). No ejecuta: la persona lo aprueba en el panel.",
  input: z.object({ id: z.string().uuid(), estado: z.enum(["activo", "inactivo"]) }),
  permissions: ["socios.editar"],
  kind: "escritura",
  health: false,
  async handler(ctx, i) {
    const { data } = await ctx.db.from("members").select("id,first_name,last_name,status").eq("id", i.id).maybeSingle();
    const m = data as { first_name: string | null; last_name: string | null; status: string } | null;
    if (!m) throw new ToolDenied();
    return propose(ctx, "socio.estado", i, `Dejar al socio ${cleanName(fullName(m), "sin nombre")} como «${i.estado}» (hoy «${m.status}»)`);
  },
});
