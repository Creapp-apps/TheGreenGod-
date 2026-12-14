import { MEMBER_STATUSES_VISIBLE } from "@/lib/socios/types";
import "server-only";
import { z } from "zod";
import { canAny } from "@/lib/auth/permissions";
import { parseLegajo, type LegajoKey } from "@/lib/socios/legajo";
import { defineTool, ToolDenied } from "../registry";
import { contactScope, fullName, matches } from "./common";

/** Campos del legajo con datos clínicos: solo para quien puede leer historia clínica. */
const HEALTH_LEGAJO: LegajoKey[] = ["resumen", "diagnostico", "sintomas", "tratamiento", "justificacion", "producto"];

type Member = {
  id: string;
  contact_id: string | null;
  first_name: string | null;
  last_name: string | null;
  dni: string | null;
  status: string;
  fee_amount: number | null;
  fee_period: string | null;
  next_due_date: string | null;
  last_payment_at: string | null;
  treating_doctor_id: string | null;
  birth_date: string | null;
  address: string | null;
  province: string | null;
  joined_at: string | null;
  notes: string | null;
  legajo: unknown;
};

export const sociosBuscar = defineTool({
  name: "socios_buscar",
  description:
    "Busca socios por nombre o DNI (sin importar tildes ni mayúsculas) y por estado (activo, inactivo, en_alta). Devuelve nombre, DNI, teléfono, email, estado, cuota y próximo vencimiento. El médico solo ve a sus pacientes. Máximo 50 resultados: afiná la búsqueda.",
  input: z.object({ q: z.string().max(80).optional(), estado: z.enum(["activo", "inactivo", "en_alta"]).optional(), limite: z.number().int().min(1).max(50).optional() }),
  permissions: ["socios.todos", "socios.propios"],
  kind: "lectura",
  health: false,
  async handler(ctx, i) {
    const scope = await contactScope(ctx, "socios");
    // «en_legajo» todavía no es socia: no se lista.
    let q = ctx.db.from("members").select("*").in("status", [...MEMBER_STATUSES_VISIBLE]);
    if (i.estado) q = q.eq("status", i.estado);
    // El alcance del médico se aplica en la consulta (antes del tope de filas), no después.
    if (scope) {
      if (scope.size === 0) return { data: [], rowCount: 0 };
      q = q.in("contact_id", [...scope]);
    }
    const { data } = await q.order("last_name", { ascending: true }).limit(2000);
    const rows = ((Array.isArray(data) ? data : []) as Member[])
      .filter((m) => !scope || (m.contact_id && scope.has(m.contact_id)))
      .filter((m) => matches(i.q, fullName(m), m.dni))
      .slice(0, i.limite ?? 50);
    const ids = rows.map((m) => m.contact_id).filter((x): x is string => !!x);
    const { data: cons } = await ctx.db.from("contacts").select("id,phone,email").in("id", ids);
    const contact = new Map(((cons ?? []) as { id: string; phone: string | null; email: string | null }[]).map((c) => [c.id, c]));
    const out = rows.map((m) => ({
      id: m.id,
      nombre: fullName(m),
      dni: m.dni,
      estado: m.status,
      telefono: contact.get(m.contact_id ?? "")?.phone ?? null,
      email: contact.get(m.contact_id ?? "")?.email ?? null,
      cuota: m.fee_amount,
      periodo: m.fee_period,
      proximo_vencimiento: m.next_due_date,
      ultimo_pago: m.last_payment_at,
    }));
    return { data: out, rowCount: out.length };
  },
});

export const socioDetalle = defineTool({
  name: "socio_detalle",
  description:
    "Ficha completa de un socio: datos personales, domicilio, cuota, médico tratante y legajo. Los campos clínicos del legajo (diagnóstico, síntomas, tratamiento) solo aparecen si tu rol puede leer historia clínica. Contiene datos personales y puede contener datos de salud.",
  input: z.object({ id: z.string().uuid() }),
  permissions: ["socios.todos", "socios.propios"],
  kind: "lectura",
  health: true,
  async handler(ctx, i) {
    const scope = await contactScope(ctx, "socios");
    const { data } = await ctx.db.from("members").select("*").eq("id", i.id).maybeSingle();
    const m = data as Member | null;
    if (!m || (scope && !(m.contact_id && scope.has(m.contact_id)))) throw new ToolDenied();
    const [con, doc] = await Promise.all([
      m.contact_id ? ctx.db.from("contacts").select("display_name,phone,email").eq("id", m.contact_id).maybeSingle() : Promise.resolve({ data: null }),
      m.treating_doctor_id ? ctx.db.from("doctors").select("full_name").eq("id", m.treating_doctor_id).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const legajo = parseLegajo(m.legajo);
    if (!canAny(ctx.principal.profile.role, ["clinica.leer"])) for (const k of HEALTH_LEGAJO) delete legajo[k];
    return {
      data: {
        id: m.id,
        nombre: fullName(m),
        dni: m.dni,
        estado: m.status,
        nacimiento: m.birth_date,
        domicilio: m.address,
        provincia: m.province,
        ingreso: m.joined_at,
        contacto: con.data ?? null,
        cuota: m.fee_amount,
        periodo: m.fee_period,
        proximo_vencimiento: m.next_due_date,
        ultimo_pago: m.last_payment_at,
        medico_tratante: (doc.data as { full_name?: string } | null)?.full_name ?? null,
        notas: m.notes,
        legajo,
      },
      rowCount: 1,
    };
  },
});
