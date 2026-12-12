import type { Consultation } from "@/lib/turnos/consultation";

type Db = Awaited<ReturnType<typeof import("@/lib/supabase/server").createServerClient>>;
type Embed<T> = T | T[] | null;
const one = <T,>(v: Embed<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export type PipelineStage = "verificar" | "confirmado" | "alta";
export type PipelineItem = { id: string; stage: PipelineStage; patient: string; doctor: string; startsAt: string; leadId: string | null; hasProof: boolean };
export type Pipeline = { verificar: PipelineItem[]; confirmado: PipelineItem[]; alta: PipelineItem[] };

type Row = {
  id: string;
  starts_at: string;
  lead_id: string | null;
  contact_id: string;
  member_id: string | null;
  payment_proof: unknown;
  consultation: Pick<Consultation, "done"> | null;
  doctors: Embed<{ full_name: string }>;
  contacts: Embed<{ display_name: string | null }>;
};

const CAP = 20;

/**
 * Recorrido de cada paciente que reserva un turno, para que Administración lo siga sin preguntar:
 *  1. «Por verificar»: pagó (subió comprobante) y la médica todavía no confirmó.
 *  2. «Confirmado»: la médica verificó el pago; falta que se realice la consulta.
 *  3. «Listo para el alta»: la consulta se realizó y la persona todavía no es socia.
 * Con una migración pendiente (columna inexistente) la tercera etapa queda vacía y las otras siguen funcionando.
 */
export async function getPipeline(db: Db): Promise<Pipeline> {
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const [ver, conf, att] = await Promise.all([
    db
      .from("appointments")
      .select("id,starts_at,lead_id,contact_id,member_id,payment_proof,doctors(full_name),contacts(display_name)")
      .eq("status", "pendiente_pago")
      .order("starts_at", { ascending: true })
      .limit(CAP),
    db
      .from("appointments")
      .select("id,starts_at,lead_id,contact_id,member_id,payment_proof,doctors(full_name),contacts(display_name)")
      .eq("status", "confirmado")
      .order("starts_at", { ascending: true })
      .limit(CAP),
    db
      .from("appointments")
      .select("id,starts_at,lead_id,contact_id,member_id,payment_proof,consultation,doctors(full_name),contacts(display_name)")
      .eq("status", "atendido")
      .gte("starts_at", since)
      .order("starts_at", { ascending: false })
      .limit(60),
  ]);
  const toItem = (r: Row, stage: PipelineStage): PipelineItem => ({
    id: r.id,
    stage,
    patient: one(r.contacts)?.display_name || "Sin nombre",
    doctor: one(r.doctors)?.full_name ?? "—",
    startsAt: r.starts_at,
    leadId: r.lead_id,
    hasProof: !!r.payment_proof,
  });
  const done = ((att.error ? [] : att.data) ?? []) as unknown as Row[];
  const finished = done.filter((r) => r.consultation?.done && !r.member_id);
  // Quien ya es socio no necesita el alta: se descartan los contactos que existen en members.
  let memberContacts = new Set<string>();
  if (finished.length) {
    const { data } = await db.from("members").select("contact_id").in("contact_id", finished.map((r) => r.contact_id));
    memberContacts = new Set(((data ?? []) as { contact_id: string }[]).map((m) => m.contact_id));
  }
  return {
    verificar: ((ver.data ?? []) as unknown as Row[]).map((r) => toItem(r, "verificar")),
    confirmado: ((conf.data ?? []) as unknown as Row[]).map((r) => toItem(r, "confirmado")),
    alta: finished.filter((r) => !memberContacts.has(r.contact_id)).slice(0, CAP).map((r) => toItem(r, "alta")),
  };
}
