"use server";

import { listControlsDue } from "@/lib/clinica/control-alerts";
import { revalidatePath } from "next/cache";
import { canProfile, requireAnyPermission, requirePermission, type Profile } from "@/lib/auth/roles";
import { patientContactIds } from "@/lib/auth/patients";
import { asTransferLog, type TransferEntry } from "@/lib/clinica/transfer";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TYPES,
  cleanTemplateData,
  EXPIRING_DAYS,
  followUpDate,
  followUpStatus,
  improvementPercent,
  safeFileName,
  type Attachment,
  type FollowUpStatus,
  type TemplateField,
} from "@/lib/clinica/logic";
import { importIntakeToAdmission, latestIntake } from "@/lib/turnos/import-intake";
import { INTAKE_MARK } from "@/lib/turnos/intake-admission";
import { admissionSchema, documentSchema, evolutionSchema, templateSchema, type AdmissionInput, type DocumentInput, type EvolutionInput, type TemplateInput } from "@/lib/clinica/schema";

// Datos de salud. Todo pasa por acá: permiso → alcance (el médico solo ve a sus pacientes) → consulta de la ONG de la sesión.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUCKET = "org-documents" as const;

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

export type Admission = {
  id: string;
  diagnosis: string | null;
  medications: string | null;
  baseline_qol: number | null;
  baseline_pain_avg: number | null;
  baseline_pain_worst: number | null;
  notes: string | null;
  updated_at: string;
};
export type EditEntry = { at: string; by: string | null; name: string | null; changes: Record<string, { from: unknown; to: unknown }> };
export type Evolution = {
  id: string;
  doctor_id: string | null;
  doctor_name: string | null;
  evolved_on: string;
  title: string;
  eva_score: number | null;
  improvement_percent: number | null;
  adverse_effects: string | null;
  notes: string | null;
  template_id: string | null;
  template_data: Record<string, unknown>;
  next_follow_up_on: string | null;
  attachments: Attachment[];
  ai_summary: { motivo: string; sintomas: string; observaciones: string; recomendaciones: string; eva: number | null } | null;
  edit_history: EditEntry[];
  created_at: string;
  updated_at: string;
};
export type ClinicalTemplate = {
  id: string;
  kind: "evolucion" | "documento";
  name: string;
  description: string | null;
  fields: TemplateField[];
  body: string | null;
  active: boolean;
};
export type ClinicalDocument = {
  id: string;
  kind: "receta" | "certificado" | "indicaciones";
  title: string;
  body: string;
  issued_on: string;
  doctor_name: string | null;
  created_at: string;
};

type Ctx = { profile: Profile; db: TenantDb; canWrite: boolean; scope: "all" | string };

async function ctx(write = false): Promise<Ctx> {
  const profile = write ? await requirePermission("clinica.escribir") : await requireAnyPermission("clinica.leer");
  const canWrite = canProfile(profile, "clinica.escribir");
  // El médico queda atado a su ficha; sin ficha vinculada no ve nada (scope inválido).
  const scope = canWrite ? (profile.doctor_id ?? "") : "all";
  return { profile, db: getTenantDb(profile.tenantId), canWrite, scope };
}

type MemberLite = { id: string; contact_id: string; first_name: string; last_name: string; dni: string };

/** El socio, solo si el usuario puede ver su historia: médico → es su paciente; presidencia → cualquiera. */
async function memberFor(c: Ctx, memberId: string): Promise<MemberLite | null> {
  if (!UUID.test(memberId) || c.scope === "") return null;
  const { data } = await c.db.from("members").select("id,contact_id,first_name,last_name,dni").eq("id", memberId).maybeSingle();
  if (!data) return null;
  const m = data as MemberLite;
  if (c.scope !== "all" && !(await patientContactIds(c.db, c.scope)).has(m.contact_id)) return null;
  return m;
}

const asAttachments = (v: unknown): Attachment[] => (Array.isArray(v) ? (v as Attachment[]).filter((a) => a && typeof a.path === "string") : []);
const asHistory = (v: unknown): EditEntry[] => (Array.isArray(v) ? (v as EditEntry[]) : []);

// ---------- Lectura de la historia ----------

export type ClinicalFile = {
  canWrite: boolean;
  /** Ficha de médico del usuario (para saber qué evoluciones puede editar). */
  myDoctorId: string | null;
  hasSignature: boolean;
  admission: Admission | null;
  /** Hay una ficha de turno (historia clínica web) todavía sin volcar a la admisión. */
  intakePending: boolean;
  /** Traslados del paciente entre médicos (los ve el médico que lo recibe). */
  transfers: TransferEntry[];
  evolutions: Evolution[];
  documents: ClinicalDocument[];
  templates: ClinicalTemplate[];
  docTemplates: ClinicalTemplate[];
  aiEnabled: boolean;
};

export async function getClinicalFile(memberId: string): Promise<ClinicalFile | null> {
  const c = await ctx();
  const member = await memberFor(c, memberId);
  if (!member) return null;
  const [adm, evo, docs, tpls, doctors, me] = await Promise.all([
    c.db.from("clinical_admissions").select("id,diagnosis,medications,baseline_qol,baseline_pain_avg,baseline_pain_worst,notes,updated_at").eq("member_id", memberId).maybeSingle(),
    c.db.from("clinical_evolutions").select("*").eq("member_id", memberId).order("evolved_on", { ascending: false }).order("created_at", { ascending: false }),
    c.db.from("clinical_documents").select("id,kind,title,body,issued_on,doctor_id,created_at").eq("member_id", memberId).order("issued_on", { ascending: false }).order("created_at", { ascending: false }),
    c.db.from("clinical_templates").select("id,kind,name,description,fields,body,active").eq("active", true).order("name"),
    c.db.from("doctors").select("id,full_name"),
    c.profile.doctor_id ? c.db.from("doctors").select("signature_path").eq("id", c.profile.doctor_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const names = new Map(((doctors.data ?? []) as { id: string; full_name: string }[]).map((d) => [d.id, d.full_name]));
  // Sin la migración 0079 la columna no existe: la consulta falla y simplemente no hay traslados que mostrar.
  const { data: tlogRow } = await c.db.from("members").select("transfer_log").eq("id", memberId).maybeSingle();
  const tlog = (tlogRow as { transfer_log?: unknown } | null)?.transfer_log;
  const templates = ((tpls.data ?? []) as unknown as ClinicalTemplate[]).map((t) => ({ ...t, fields: (t.fields ?? []) as TemplateField[] }));
  const { aiConfigured } = await import("@/lib/clinica/audio-ai");
  return {
    canWrite: c.canWrite,
    myDoctorId: c.profile.doctor_id,
    hasSignature: !!(me.data as { signature_path: string | null } | null)?.signature_path,
    admission: (adm.data as Admission | null) ?? null,
    intakePending: c.canWrite && !(adm.data as Admission | null)?.notes?.includes(INTAKE_MARK) && !!(await latestIntake(c.db, member.contact_id)),
    transfers: asTransferLog(tlog),
    evolutions: ((evo.data ?? []) as Record<string, unknown>[]).map((e) => ({
      id: e.id as string,
      doctor_id: (e.doctor_id as string | null) ?? null,
      doctor_name: e.doctor_id ? (names.get(e.doctor_id as string) ?? null) : null,
      evolved_on: e.evolved_on as string,
      title: e.title as string,
      eva_score: (e.eva_score as number | null) ?? null,
      improvement_percent: e.improvement_percent == null ? null : Number(e.improvement_percent),
      adverse_effects: (e.adverse_effects as string | null) ?? null,
      notes: (e.notes as string | null) ?? null,
      template_id: (e.template_id as string | null) ?? null,
      template_data: (e.template_data as Record<string, unknown>) ?? {},
      next_follow_up_on: (e.next_follow_up_on as string | null) ?? null,
      attachments: asAttachments(e.attachments),
      ai_summary: (e.ai_summary as Evolution["ai_summary"]) ?? null,
      edit_history: asHistory(e.edit_history),
      created_at: e.created_at as string,
      updated_at: e.updated_at as string,
    })),
    documents: ((docs.data ?? []) as Record<string, unknown>[]).map((d) => ({
      id: d.id as string,
      kind: d.kind as ClinicalDocument["kind"],
      title: d.title as string,
      body: d.body as string,
      issued_on: d.issued_on as string,
      doctor_name: d.doctor_id ? (names.get(d.doctor_id as string) ?? null) : null,
      created_at: d.created_at as string,
    })),
    templates: templates.filter((t) => t.kind === "evolucion"),
    docTemplates: templates.filter((t) => t.kind === "documento"),
    aiEnabled: aiConfigured() && c.canWrite,
  };
}

// ---------- Admisión ----------

/** Vuelca a la admisión la historia clínica que la persona completó al reservar su turno (agrega a las notas, no pisa nada). */
export async function importAppointmentIntake(memberId: string): Promise<Result> {
  const c = await ctx(true);
  const member = await memberFor(c, memberId);
  if (!member) return fail("no_encontrado");
  const done = await importIntakeToAdmission(c.db, c.profile.tenantId, memberId, member.contact_id, c.profile.id);
  if (!done) return fail("sin_intake");
  revalidatePath(`/admin/socios/${memberId}`);
  return { ok: true };
}

export async function saveAdmission(memberId: string, input: AdmissionInput): Promise<Result> {
  const c = await ctx(true);
  const member = await memberFor(c, memberId);
  if (!member) return fail("no_encontrado");
  const parsed = admissionSchema.safeParse(input);
  if (!parsed.success) return fail("datos_invalidos");
  const v = parsed.data;
  const { error } = await c.db.from("clinical_admissions").upsert(
    {
      tenant_id: c.profile.tenantId,
      member_id: memberId,
      diagnosis: v.diagnosis ?? null,
      medications: v.medications ?? null,
      baseline_qol: v.baseline_qol ?? null,
      baseline_pain_avg: v.baseline_pain_avg ?? null,
      baseline_pain_worst: v.baseline_pain_worst ?? null,
      notes: v.notes ?? null,
      created_by: c.profile.id,
    },
    { onConflict: "tenant_id,member_id" },
  );
  if (error) return fail("error_guardar");
  revalidatePath(`/admin/socios/${memberId}`);
  return { ok: true };
}

// ---------- Evoluciones ----------

async function doctorSignature(c: Ctx): Promise<string | null> {
  if (!c.profile.doctor_id) return null;
  const { data } = await c.db.from("doctors").select("signature_path").eq("id", c.profile.doctor_id).maybeSingle();
  return (data as { signature_path: string | null } | null)?.signature_path ?? null;
}

async function resolveTemplate(c: Ctx, templateId: string | null | undefined, raw: Record<string, unknown>): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  if (!templateId) return { ok: true, data: {} };
  const { data } = await c.db.from("clinical_templates").select("fields,kind").eq("id", templateId).maybeSingle();
  if (!data || (data as { kind: string }).kind !== "evolucion") return { ok: false, error: "plantilla_invalida" };
  const { data: clean, missing } = cleanTemplateData(((data as unknown as { fields: TemplateField[] }).fields ?? []) as TemplateField[], raw);
  if (missing.length) return { ok: false, error: "campos_obligatorios" };
  return { ok: true, data: clean };
}

export async function createEvolution(memberId: string, input: EvolutionInput): Promise<Result<{ id: string }>> {
  const c = await ctx(true);
  const member = await memberFor(c, memberId);
  if (!member || !c.profile.doctor_id) return fail("no_encontrado");
  if (!(await doctorSignature(c))) return fail("sin_firma"); // sin firma cargada no se puede evolucionar
  const parsed = evolutionSchema.safeParse(input);
  if (!parsed.success) return fail("datos_invalidos");
  const v = parsed.data;
  const tpl = await resolveTemplate(c, v.template_id, v.template_data ?? {});
  if (!tpl.ok) return fail(tpl.error);
  const { data: prev } = await c.db.from("clinical_evolutions").select("eva_score").eq("member_id", memberId).order("evolved_on", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await c.db
    .from("clinical_evolutions")
    .insert({
      tenant_id: c.profile.tenantId,
      member_id: memberId,
      doctor_id: c.profile.doctor_id,
      evolved_on: v.evolved_on,
      title: v.title,
      eva_score: v.eva_score ?? null,
      improvement_percent: improvementPercent((prev as { eva_score: number | null } | null)?.eva_score, v.eva_score ?? null),
      adverse_effects: v.adverse_effects ?? null,
      notes: v.notes ?? null,
      template_id: v.template_id ?? null,
      template_data: tpl.data as never,
      next_follow_up_on: v.follow_up_months ? followUpDate(v.evolved_on, v.follow_up_months) : null,
      ai_summary: (v.ai_summary ?? null) as never,
      created_by: c.profile.id,
    })
    .select("id")
    .single();
  if (error || !data) return fail("error_guardar");
  revalidatePath(`/admin/socios/${memberId}`);
  revalidatePath("/admin/panel-medico");
  return { ok: true, id: (data as { id: string }).id };
}

const TRACKED = ["title", "evolved_on", "eva_score", "adverse_effects", "notes", "next_follow_up_on", "template_data"] as const;

export async function updateEvolution(evolutionId: string, input: EvolutionInput): Promise<Result> {
  const c = await ctx(true);
  if (!UUID.test(evolutionId)) return fail("no_encontrado");
  const { data: cur } = await c.db.from("clinical_evolutions").select("*").eq("id", evolutionId).maybeSingle();
  const old = cur as Record<string, unknown> | null;
  if (!old || old.doctor_id !== c.profile.doctor_id) return fail("no_encontrado"); // solo edita quien la escribió
  const member = await memberFor(c, old.member_id as string);
  if (!member) return fail("no_encontrado");
  const parsed = evolutionSchema.safeParse(input);
  if (!parsed.success) return fail("datos_invalidos");
  const v = parsed.data;
  const tpl = await resolveTemplate(c, (old.template_id as string | null) ?? null, v.template_data ?? {});
  if (!tpl.ok) return fail(tpl.error);
  const next: Record<string, unknown> = {
    title: v.title,
    evolved_on: v.evolved_on,
    eva_score: v.eva_score ?? null,
    adverse_effects: v.adverse_effects ?? null,
    notes: v.notes ?? null,
    next_follow_up_on: v.follow_up_months ? followUpDate(v.evolved_on, v.follow_up_months) : (old.next_follow_up_on as string | null),
    template_data: old.template_id ? tpl.data : old.template_data,
  };
  if (v.follow_up_months === null) next.next_follow_up_on = null;
  const changes: EditEntry["changes"] = {};
  for (const k of TRACKED) if (JSON.stringify(old[k] ?? null) !== JSON.stringify(next[k] ?? null)) changes[k] = { from: old[k] ?? null, to: next[k] ?? null };
  if (Object.keys(changes).length === 0) return { ok: true };
  const entry: EditEntry = { at: new Date().toISOString(), by: c.profile.id, name: c.profile.full_name, changes };
  const { error } = await c.db
    .from("clinical_evolutions")
    .update({ ...(next as object), template_data: next.template_data as never, updated_by: c.profile.id, edit_history: [...asHistory(old.edit_history), entry] as never })
    .eq("id", evolutionId);
  if (error) return fail("error_guardar");
  revalidatePath(`/admin/socios/${old.member_id as string}`);
  revalidatePath("/admin/panel-medico");
  return { ok: true };
}

// ---------- Adjuntos (bucket privado) ----------

export async function addAttachment(evolutionId: string, form: FormData): Promise<Result<{ attachment: Attachment }>> {
  const c = await ctx(true);
  const file = form.get("file");
  if (!(file instanceof File) || !UUID.test(evolutionId)) return fail("archivo_invalido");
  if (file.size === 0 || file.size > ATTACHMENT_MAX_BYTES) return fail("archivo_grande");
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return fail("tipo_no_permitido");
  const { data: cur } = await c.db.from("clinical_evolutions").select("member_id,doctor_id,attachments").eq("id", evolutionId).maybeSingle();
  const evo = cur as { member_id: string; doctor_id: string | null; attachments: unknown } | null;
  if (!evo || evo.doctor_id !== c.profile.doctor_id || !(await memberFor(c, evo.member_id))) return fail("no_encontrado");
  const list = asAttachments(evo.attachments);
  if (list.length >= 10) return fail("demasiados_adjuntos");
  const rel = `clinical/${evo.member_id}/${evolutionId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
  let path: string;
  try {
    path = await getTenantStorage(c.profile.tenantId).upload(BUCKET, rel, await file.arrayBuffer(), { contentType: file.type });
  } catch {
    return fail("error_subir");
  }
  const attachment: Attachment = { path, name: safeFileName(file.name), size: file.size, type: file.type };
  const { error } = await c.db.from("clinical_evolutions").update({ attachments: [...list, attachment] as never, updated_by: c.profile.id }).eq("id", evolutionId);
  if (error) {
    await getTenantStorage(c.profile.tenantId).remove(BUCKET, [path]).catch(() => {});
    return fail("error_guardar");
  }
  revalidatePath(`/admin/socios/${evo.member_id}`);
  return { ok: true, attachment };
}

/** URL firmada y corta (2 min) de un adjunto. Solo de evoluciones a las que el usuario tiene acceso. */
export async function getAttachmentUrl(evolutionId: string, path: string): Promise<Result<{ url: string }>> {
  const c = await ctx();
  if (!UUID.test(evolutionId)) return fail("no_encontrado");
  const { data } = await c.db.from("clinical_evolutions").select("member_id,attachments").eq("id", evolutionId).maybeSingle();
  const evo = data as { member_id: string; attachments: unknown } | null;
  if (!evo || !(await memberFor(c, evo.member_id)) || !asAttachments(evo.attachments).some((a) => a.path === path)) return fail("no_encontrado");
  try {
    return { ok: true, url: await getTenantStorage(c.profile.tenantId).signedUrl(BUCKET, path, 120) };
  } catch {
    return fail("error_url");
  }
}

export async function removeAttachment(evolutionId: string, path: string): Promise<Result> {
  const c = await ctx(true);
  if (!UUID.test(evolutionId)) return fail("no_encontrado");
  const { data } = await c.db.from("clinical_evolutions").select("member_id,doctor_id,attachments").eq("id", evolutionId).maybeSingle();
  const evo = data as { member_id: string; doctor_id: string | null; attachments: unknown } | null;
  if (!evo || evo.doctor_id !== c.profile.doctor_id) return fail("no_encontrado");
  const list = asAttachments(evo.attachments);
  if (!list.some((a) => a.path === path)) return fail("no_encontrado");
  const { error } = await c.db.from("clinical_evolutions").update({ attachments: list.filter((a) => a.path !== path) as never, updated_by: c.profile.id }).eq("id", evolutionId);
  if (error) return fail("error_guardar");
  await getTenantStorage(c.profile.tenantId).remove(BUCKET, [path]).catch(() => {});
  revalidatePath(`/admin/socios/${evo.member_id}`);
  return { ok: true };
}

// ---------- Plantillas ----------

export async function listTemplates(): Promise<ClinicalTemplate[]> {
  const c = await ctx(true);
  const { data } = await c.db.from("clinical_templates").select("id,kind,name,description,fields,body,active").order("kind").order("name");
  return ((data ?? []) as unknown as ClinicalTemplate[]).map((t) => ({ ...t, fields: (t.fields ?? []) as TemplateField[] }));
}

export async function saveTemplate(id: string | null, input: TemplateInput): Promise<Result<{ id: string }>> {
  const c = await ctx(true);
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message === "body_requerido" ? "body_requerido" : parsed.error.issues[0]?.message === "opciones_requeridas" ? "opciones_requeridas" : "datos_invalidos");
  const v = parsed.data;
  const row = { kind: v.kind, name: v.name, description: v.description ?? null, fields: (v.kind === "evolucion" ? v.fields : []) as never, body: v.kind === "documento" ? (v.body ?? null) : null };
  if (id) {
    if (!UUID.test(id)) return fail("no_encontrado");
    const { error } = await c.db.from("clinical_templates").update(row).eq("id", id);
    if (error) return fail("error_guardar");
    revalidatePath("/admin/plantillas");
    return { ok: true, id };
  }
  const { data, error } = await c.db.from("clinical_templates").insert({ ...row, tenant_id: c.profile.tenantId, created_by: c.profile.id }).select("id").single();
  if (error || !data) return fail("error_guardar");
  revalidatePath("/admin/plantillas");
  return { ok: true, id: (data as { id: string }).id };
}

export async function setTemplateActive(id: string, active: boolean): Promise<Result> {
  const c = await ctx(true);
  if (!UUID.test(id)) return fail("no_encontrado");
  const { error } = await c.db.from("clinical_templates").update({ active }).eq("id", id);
  if (error) return fail("error_guardar");
  revalidatePath("/admin/plantillas");
  return { ok: true };
}

// ---------- Firma ----------

const PNG_PREFIX = "data:image/png;base64,";

export async function getSignatureState(): Promise<{ hasSignature: boolean; url: string | null; hasDoctor: boolean }> {
  const c = await ctx(true);
  if (!c.profile.doctor_id) return { hasSignature: false, url: null, hasDoctor: false };
  const path = await doctorSignature(c);
  if (!path) return { hasSignature: false, url: null, hasDoctor: true };
  const url = await getTenantStorage(c.profile.tenantId).signedUrl(BUCKET, path, 120).catch(() => null);
  return { hasSignature: true, url, hasDoctor: true };
}

export async function saveSignature(dataUrl: string): Promise<Result> {
  const c = await ctx(true);
  if (!c.profile.doctor_id) return fail("sin_intake");
  if (typeof dataUrl !== "string" || !dataUrl.startsWith(PNG_PREFIX) || dataUrl.length > 400_000) return fail("firma_invalida");
  const bytes = Buffer.from(dataUrl.slice(PNG_PREFIX.length), "base64");
  // Firma PNG de verdad (cabecera) y de tamaño razonable.
  if (bytes.length < 200 || bytes.length > 250_000 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return fail("firma_invalida");
  let path: string;
  try {
    path = await getTenantStorage(c.profile.tenantId).upload(BUCKET, `signatures/${c.profile.doctor_id}.png`, new Uint8Array(bytes).buffer as ArrayBuffer, { contentType: "image/png", upsert: true });
  } catch {
    return fail("error_subir");
  }
  const { error } = await c.db.from("doctors").update({ signature_path: path }).eq("id", c.profile.doctor_id);
  if (error) return fail("error_guardar");
  revalidatePath("/admin/configuracion");
  return { ok: true };
}

// ---------- Documentos (recetas, certificados, indicaciones) ----------

export async function createDocument(memberId: string, input: DocumentInput): Promise<Result<{ id: string }>> {
  const c = await ctx(true);
  const member = await memberFor(c, memberId);
  if (!member || !c.profile.doctor_id) return fail("no_encontrado");
  if (!(await doctorSignature(c))) return fail("sin_firma");
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) return fail("datos_invalidos");
  const today = todayInTz(new Date(), await getClubTz(c.db));
  const { data, error } = await c.db
    .from("clinical_documents")
    .insert({ tenant_id: c.profile.tenantId, member_id: memberId, doctor_id: c.profile.doctor_id, issued_on: today, created_by: c.profile.id, ...parsed.data })
    .select("id")
    .single();
  if (error || !data) return fail("error_guardar");
  revalidatePath(`/admin/socios/${memberId}`);
  return { ok: true, id: (data as { id: string }).id };
}

/** Datos del socio y del médico para completar un modelo de documento. */
export async function getDocumentVars(memberId: string): Promise<Record<string, string> | null> {
  const c = await ctx(true);
  const member = await memberFor(c, memberId);
  if (!member || !c.profile.doctor_id) return null;
  const [{ data: doc }, tz] = await Promise.all([c.db.from("doctors").select("full_name,matricula").eq("id", c.profile.doctor_id).maybeSingle(), getClubTz(c.db)]);
  const d = doc as { full_name: string; matricula: string | null } | null;
  const [y, m, day] = todayInTz(new Date(), tz).split("-");
  return { socio: `${member.first_name} ${member.last_name}`, dni: member.dni, fecha: `${day}/${m}/${y}`, medico: d?.full_name ?? "", matricula: d?.matricula ?? "" };
}

// ---------- Panel del médico ----------

export type PanelData = {
  hasSignature: boolean;
  patients: number;
  overdue: { member_id: string; name: string; date: string }[];
  expiring: { member_id: string; name: string; date: string }[];
  recent: { id: string; member_id: string; name: string; title: string; evolved_on: string; eva_score: number | null }[];
};

export async function getPanelData(): Promise<PanelData> {
  const c = await ctx(true);
  const empty: PanelData = { hasSignature: false, patients: 0, overdue: [], expiring: [], recent: [] };
  if (!c.profile.doctor_id) return empty;
  const [contactIds, today, sig] = await Promise.all([patientContactIds(c.db, c.profile.doctor_id), getClubTz(c.db).then((tz) => todayInTz(new Date(), tz)), doctorSignature(c)]);
  const { data: mem } = await c.db.from("members").select("id,contact_id,first_name,last_name").order("last_name");
  const members = ((mem ?? []) as { id: string; contact_id: string; first_name: string; last_name: string }[]).filter((m) => contactIds.has(m.contact_id));
  const nameOf = new Map(members.map((m) => [m.id, `${m.last_name}, ${m.first_name}`]));
  const { data: evo } = await c.db
    .from("clinical_evolutions")
    .select("id,member_id,title,evolved_on,eva_score,next_follow_up_on,created_at")
    .eq("doctor_id", c.profile.doctor_id)
    .order("evolved_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  const rows = ((evo ?? []) as { id: string; member_id: string; title: string; evolved_on: string; eva_score: number | null; next_follow_up_on: string | null }[]).filter((e) => nameOf.has(e.member_id));
  // El control vigente de cada socio es el de su evolución más reciente.
  const latest = new Map<string, (typeof rows)[number]>();
  for (const e of rows) if (!latest.has(e.member_id)) latest.set(e.member_id, e);
  const overdue: PanelData["overdue"] = [];
  const expiring: PanelData["expiring"] = [];
  for (const e of latest.values()) {
    const st: FollowUpStatus = followUpStatus(e.next_follow_up_on, today);
    const item = { member_id: e.member_id, name: nameOf.get(e.member_id) ?? "", date: e.next_follow_up_on ?? "" };
    if (st === "vencido") overdue.push(item);
    else if (st === "por_vencer") expiring.push(item);
  }
  // Socios sin evoluciones cuyo próximo control salió de la consulta inicial.
  const have = new Set([...overdue, ...expiring].map((i) => i.member_id));
  for (const d of await listControlsDue(c.db, today, EXPIRING_DAYS, { includeOverdue: true }).catch(() => [])) {
    if (!d.key.startsWith("c:") || !d.memberId || d.doctorId !== c.profile.doctor_id || have.has(d.memberId)) continue;
    (d.daysLeft < 0 ? overdue : expiring).push({ member_id: d.memberId, name: nameOf.get(d.memberId) ?? d.name, date: d.date });
  }
  const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
  return {
    hasSignature: !!sig,
    patients: members.length,
    overdue: overdue.sort(byDate),
    expiring: expiring.sort(byDate),
    recent: rows.slice(0, 8).map((e) => ({ id: e.id, member_id: e.member_id, name: nameOf.get(e.member_id) ?? "", title: e.title, evolved_on: e.evolved_on, eva_score: e.eva_score })),
  };
}
