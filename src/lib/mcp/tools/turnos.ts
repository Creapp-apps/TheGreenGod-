import "server-only";
import { z } from "zod";
import { canAny } from "@/lib/auth/permissions";
import { getClubTz } from "@/lib/time/zone";
import { defineTool, ToolDenied } from "../registry";
import { doctorScope, rangeCheck, rangeShape, RANGE_MESSAGE } from "./common";

const DAY = 86_400_000;
const ESTADOS = ["pendiente_pago", "confirmado", "completado", "cancelado", "ausente"] as const;

const localDate = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
const localTime = (iso: string, tz: string) => new Intl.DateTimeFormat("es-AR", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

type Appt = {
  id: string;
  doctor_id: string;
  contact_id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  origin: string | null;
  fee_amount: number | null;
  payment_proof: string | null;
  notes: string | null;
};

export const turnosListar = defineTool({
  name: "turnos_listar",
  description:
    "Lista los turnos médicos de un rango de fechas (hasta 92 días), con médico, paciente, estado (pendiente_pago, confirmado, completado, cancelado, ausente), origen y si tiene comprobante de pago. Úsala para «¿quién tiene turnos mañana?» o «¿qué turnos esperan verificación de pago?». El médico solo ve los suyos.",
  input: z.object({ ...rangeShape, medico_id: z.string().uuid().optional(), estado: z.enum(ESTADOS).optional() }).refine(rangeCheck, RANGE_MESSAGE),
  permissions: ["turnos.todos", "turnos.propios"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const mine = doctorScope(ctx, "turnos");
    if (mine && i.medico_id && i.medico_id !== mine) throw new ToolDenied();
    const doctorId = mine ?? i.medico_id ?? null;
    const tz = await getClubTz(ctx.db);
    const from = new Date(Date.parse(`${i.desde}T00:00:00Z`) - DAY).toISOString();
    const to = new Date(Date.parse(`${i.hasta}T00:00:00Z`) + 2 * DAY).toISOString();
    let q = ctx.db.from("appointments").select("*").gte("starts_at", from).lt("starts_at", to);
    if (doctorId) q = q.eq("doctor_id", doctorId);
    if (i.estado) q = q.eq("status", i.estado);
    const { data } = await q.order("starts_at", { ascending: true }).limit(500);
    const appts = ((Array.isArray(data) ? data : []) as Appt[]).filter((a) => {
      const d = localDate(a.starts_at, tz);
      return d >= i.desde && d <= i.hasta;
    });
    const [docs, cons] = await Promise.all([
      ctx.db.from("doctors").select("id,full_name"),
      ctx.db.from("contacts").select("id,display_name").in("id", [...new Set(appts.map((a) => a.contact_id))]),
    ]);
    const doctorName = new Map(((docs.data ?? []) as { id: string; full_name: string }[]).map((d) => [d.id, d.full_name]));
    const contactName = new Map(((cons.data ?? []) as { id: string; display_name: string | null }[]).map((c) => [c.id, c.display_name]));
    const rows = appts.map((a) => ({
      id: a.id,
      fecha: localDate(a.starts_at, tz),
      hora: localTime(a.starts_at, tz),
      medico: doctorName.get(a.doctor_id) ?? null,
      paciente: contactName.get(a.contact_id) ?? null,
      estado: a.status,
      origen: a.origin,
      monto: a.fee_amount,
      tiene_comprobante: !!a.payment_proof,
    }));
    return { data: rows, rowCount: rows.length };
  },
});

export const turnosDetalle = defineTool({
  name: "turnos_detalle",
  description:
    "Detalle de un turno: datos del turno, paciente, motivo de consulta cargado al reservar y notas. Si tu rol puede leer historia clínica, incluye también la consulta clínica. Contiene datos de salud.",
  input: z.object({ id: z.string().uuid() }),
  permissions: ["turnos.todos", "turnos.propios"],
  kind: "lectura",
  health: true,
  async handler(ctx, i) {
    const mine = doctorScope(ctx, "turnos");
    const { data } = await ctx.db.from("appointments").select("*").eq("id", i.id).maybeSingle();
    const a = data as (Appt & { intake?: unknown; consultation?: unknown; lead_id?: string | null; member_id?: string | null; meeting_url?: string | null }) | null;
    // Mismo mensaje exista o no el turno: no se revela si el id es de otro médico.
    if (!a || (mine && a.doctor_id !== mine)) throw new ToolDenied();
    const [doc, con] = await Promise.all([
      ctx.db.from("doctors").select("id,full_name").eq("id", a.doctor_id).maybeSingle(),
      ctx.db.from("contacts").select("id,display_name,phone,email").eq("id", a.contact_id).maybeSingle(),
    ]);
    const out: Record<string, unknown> = {
      id: a.id,
      inicio: a.starts_at,
      fin: a.ends_at,
      estado: a.status,
      origen: a.origin,
      monto: a.fee_amount,
      tiene_comprobante: !!a.payment_proof,
      medico: (doc.data as { full_name?: string } | null)?.full_name ?? null,
      paciente: con.data ?? null,
      notas: a.notes,
      intake: a.intake ?? null,
      enlace_videollamada: a.meeting_url ?? null,
    };
    if (canAny(ctx.principal.profile.role, ["clinica.leer"])) out.consulta_clinica = a.consultation ?? null;
    return { data: out, rowCount: 1 };
  },
});
