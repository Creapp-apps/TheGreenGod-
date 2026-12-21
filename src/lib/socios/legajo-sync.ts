import type { TenantDb } from "@/lib/tenant/db";
import { renewalReminderDates } from "@/lib/expedientes/dates";
import { addYears, REPROCANN_YEARS, type Legajo } from "./legajo";

// Lo que el legajo carga en otros módulos, para no tener la misma información en dos lugares:
//   · REPROCANN con N° de trámite y emisión → expediente «aprobado» (el vencimiento activa los recordatorios de renovación).
//     Si el expediente lo había cargado el legajo y cambia la credencial, se actualiza; lo editado a mano no se toca.
//   · Información clínica → admisión clínica del socio (diagnóstico si estaba vacío + bloque «Legajo» en las notas).
// Todo es de mejor esfuerzo y nunca pisa lo que ya cargó el equipo: el socio ya existe cuando esto corre.

const NOTES_MAX = 8000;
const BLOCK = /\[Legajo\][\s\S]*?\[\/Legajo\]/;

export function clinicalBlock(l: Legajo): string | null {
  const rows: [string, string | undefined][] = [
    ["Historia clínica (resumen)", l.resumen],
    ["Síntomas", l.sintomas],
    ["Tratamiento indicado", l.tratamiento],
    ["Justificación del esquema", l.justificacion],
    ["Producto indicado", l.producto],
  ];
  const lines = rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  return lines.length ? `[Legajo]\n${lines.join("\n")}\n[/Legajo]` : null;
}

export async function syncLegajo(db: TenantDb, tenantId: string, ids: { memberId: string; contactId: string; userId?: string | null }, l: Legajo): Promise<{ case: boolean; admission: boolean }> {
  const out = { case: false, admission: false };
  try {
    if (l.tramite && l.emision) {
      const { data: active } = await db.from("reprocann_cases").select("id,status,codigo_vinculacion,notes").eq("contact_id", ids.contactId).not("status", "in", "(vencido,rechazado)").maybeSingle();
      const cur = active as { id: string; status: string; codigo_vinculacion: string | null; notes: string | null } | null;
      const expires = l.vencimiento ?? addYears(l.emision, REPROCANN_YEARS);
      const note = `Trámite N° ${l.tramite}. Cargado desde el legajo.`;
      const remind = async (caseId: string) => {
        if (!expires) return;
        const reminders = renewalReminderDates(expires).map((d) => ({ tenant_id: tenantId, case_id: caseId, type: "recordatorio_renovacion", scheduled_for: d, message: "Se acerca la renovación de tu REPROCANN." }));
        if (reminders.length) await db.from("case_events").insert(reminders as never);
      };
      // El expediente sigue como lo dejó el legajo (mismo código que anotó) y ahora la credencial trae otro trámite.
      const loadedCode = cur?.status === "aprobado" ? /^Trámite N° (.+)\. Cargado desde el legajo\.$/.exec(cur.notes ?? "")?.[1] : undefined;
      if (cur && loadedCode && loadedCode === cur.codigo_vinculacion && loadedCode !== l.tramite) {
        const { error } = await db.from("reprocann_cases").update({ codigo_vinculacion: l.tramite, approved_at: l.emision, expires_at: expires, notes: note } as never).eq("id", cur.id);
        if (!error) {
          out.case = true;
          await db.from("case_events").update({ status: "omitido" } as never).eq("case_id", cur.id).eq("type", "recordatorio_renovacion").eq("status", "pendiente");
          await remind(cur.id);
        }
      }
      if (!active) {
        const { data: created, error } = await db
          .from("reprocann_cases")
          .insert({ tenant_id: tenantId, contact_id: ids.contactId, member_id: ids.memberId, status: "aprobado", approved_at: l.emision, expires_at: expires, codigo_vinculacion: l.tramite, notes: note, created_by: ids.userId ?? null } as never)
          .select("id")
          .single();
        const caseId = (created as { id: string } | null)?.id;
        if (!error && caseId) {
          out.case = true;
          await db.from("case_events").insert({ tenant_id: tenantId, case_id: caseId, type: "cambio_estado", from_status: "aprobado", to_status: "aprobado", status: "enviado", message: "Expediente cargado desde el legajo (trámite aprobado)." } as never);
          await remind(caseId);
        }
      }
    }
  } catch {
    /* sin detalle: puede traer datos de salud */
  }
  try {
    const block = clinicalBlock(l);
    if (block || l.diagnostico) {
      const { data: cur } = await db.from("clinical_admissions").select("id,diagnosis,notes").eq("member_id", ids.memberId).maybeSingle();
      const row = cur as { id: string; diagnosis: string | null; notes: string | null } | null;
      const notes = block ? (row?.notes && BLOCK.test(row.notes) ? row.notes.replace(BLOCK, block) : [row?.notes?.trim(), block].filter(Boolean).join("\n\n")).slice(0, NOTES_MAX) : (row?.notes ?? null);
      const patch = { diagnosis: row?.diagnosis ?? l.diagnostico ?? null, notes };
      const { error } = row
        ? await db.from("clinical_admissions").update(patch as never).eq("id", row.id)
        : await db.from("clinical_admissions").insert({ tenant_id: tenantId, member_id: ids.memberId, created_by: ids.userId ?? null, ...patch } as never);
      out.admission = !error;
    }
  } catch {
    /* idem */
  }
  return out;
}
