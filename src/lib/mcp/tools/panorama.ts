import "server-only";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { scopeDoctorId } from "@/lib/auth/scope";
import { getClubTz } from "@/lib/time/zone";
import { defineTool } from "../registry";

const localDate = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

export const panoramaResumen = defineTool({
  name: "panorama_resumen",
  description:
    "Resumen del día como el Panorama del panel: turnos de hoy y por verificar pago, socios activos, solicitudes de incorporación en curso, conversaciones sin leer y cuotas vencidas. Cada persona ve solo los números de lo que su rol puede ver.",
  input: z.object({}),
  permissions: ["turnos.todos", "turnos.propios", "socios.todos", "socios.editar", "bandeja", "finanzas"],
  kind: "lectura",
  health: false,
  async handler(ctx) {
    const role = ctx.principal.profile.role;
    const out: Record<string, number> = {};
    const scope = scopeDoctorId(ctx.principal.profile, "turnos");
    if (scope !== null) {
      const tz = await getClubTz(ctx.db);
      const today = localDate(new Date().toISOString(), tz);
      let q = ctx.db.from("appointments").select("*").in("status", ["pendiente_pago", "confirmado"]);
      if (scope !== "all") q = q.eq("doctor_id", scope);
      const { data } = await q.limit(2000);
      const appts = (Array.isArray(data) ? data : []) as { starts_at: string; status: string }[];
      out.turnos_hoy = appts.filter((a) => localDate(a.starts_at, tz) === today).length;
      out.turnos_por_verificar_pago = appts.filter((a) => a.status === "pendiente_pago").length;
    }
    if (can(role, "socios.todos")) {
      const { data } = await ctx.db.from("members").select("*").eq("status", "activo").limit(5000);
      out.socios_activos = Array.isArray(data) ? data.length : 0;
    }
    if (can(role, "socios.editar")) {
      const { data } = await ctx.db.from("member_onboarding").select("*").limit(1000);
      out.incorporacion_en_curso = (Array.isArray(data) ? (data as { step: string }[]) : []).filter((c) => c.step !== "activa" && c.step !== "descartada").length;
    }
    if (can(role, "bandeja")) {
      const { data } = await ctx.db.from("conversations").select("*").limit(1000);
      out.conversaciones_sin_leer = (Array.isArray(data) ? (data as { unread: number | null }[]) : []).filter((c) => (c.unread ?? 0) > 0).length;
    }
    if (can(role, "finanzas")) {
      const t = new Date().toISOString().slice(0, 10);
      const { data } = await ctx.db.from("members").select("*").eq("status", "activo").limit(5000);
      out.cuotas_vencidas = (Array.isArray(data) ? (data as { next_due_date: string | null }[]) : []).filter((m) => m.next_due_date && m.next_due_date < t).length;
    }
    return { data: out, rowCount: 1 };
  },
});
