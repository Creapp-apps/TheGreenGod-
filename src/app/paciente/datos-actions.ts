"use server";

import { getTenantDb } from "@/lib/tenant/db";
import { requirePatient } from "@/lib/paciente/session";
import { MODALIDAD_OPTIONS, SEXO_OPTIONS, composeAddress, parseLegajo } from "@/lib/socios/legajo";
import { parseFiles } from "@/lib/socios/member-extras";

// «Mis datos» del paciente: todo lo que cargó o firmó durante el trámite, y la lista de sus documentos. Solo los suyos.

export type DataSection = { title: string; rows: [string, string][] };
export type PatientDoc = { kind: string; label: string; hint: string };
export type MyData = { sections: DataSection[]; docs: PatientDoc[] };

const iso = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).split("-").reverse().join("/") : "");
const label = (opts: { value: string; label: string }[], v: string | undefined) => opts.find((o) => o.value === v)?.label ?? "";
const keep = (rows: [string, string | null | undefined][]): [string, string][] => rows.filter((r): r is [string, string] => !!r[1]);

/** Documentos que pueden existir, en el orden en que se muestran. `file` = adjunto del legajo; el resto se arma al pedirlo. */
const DOCS: { kind: string; label: string; hint: string; file?: boolean }[] = [
  { kind: "credencial", label: "Credencial REPROCANN", hint: "Frente", file: true },
  { kind: "credencial_dorso", label: "Credencial REPROCANN", hint: "Dorso", file: true },
  { kind: "dni_frente", label: "DNI", hint: "Frente", file: true },
  { kind: "dni_dorso", label: "DNI", hint: "Dorso", file: true },
  { kind: "dj", label: "Declaración jurada", hint: "Firmada" },
  { kind: "consent_reprocann", label: "Consentimiento bilateral informado", hint: "Firmado", file: true },
  { kind: "consent_ley25326", label: "Consentimiento de datos personales", hint: "Ley 25.326", file: true },
  { kind: "legajo", label: "Legajo de paciente", hint: "Documento completo" },
];

export async function misDatos(): Promise<MyData> {
  const me = await requirePatient();
  const db = getTenantDb(me.tenantId);
  const { data } = await db
    .from("members")
    .select("first_name,last_name,dni,birth_date,address,province,joined_at,legajo,files,source_lead_id,contact:contacts(phone,email)")
    .eq("id", me.memberId)
    .maybeSingle();
  const m = data as unknown as {
    first_name: string; last_name: string; dni: string | null; birth_date: string | null; address: string | null; province: string | null; joined_at: string | null;
    legajo: unknown; files: unknown; source_lead_id: string | null; contact: { phone: string | null; email: string | null } | null;
  } | null;
  if (!m) return { sections: [], docs: [] };
  const l = parseLegajo(m.legajo);
  const files = parseFiles(m.files);

  const sections: DataSection[] = [
    {
      title: "Datos personales",
      rows: keep([
        ["Nombre y apellido", `${m.first_name} ${m.last_name}`.trim()],
        ["DNI", m.dni],
        ["Fecha de nacimiento", iso(m.birth_date)],
        ["Sexo", label(SEXO_OPTIONS, l.sexo)],
        ["Nacionalidad", l.nacionalidad],
        ["Domicilio", composeAddress(l) ?? m.address],
        ["Código postal", l.cp],
        ["Provincia", m.province],
        ["Teléfono", m.contact?.phone],
        ["Email", m.contact?.email],
      ]),
    },
    {
      title: "REPROCANN",
      rows: keep([
        ["Trámite", l.tramite],
        ["Modalidad", label(MODALIDAD_OPTIONS, l.modalidad)],
        ["Emisión", iso(l.emision)],
        ["Vigente hasta", iso(l.vencimiento)],
        ["Cantidad de plantas", l.plantas_cantidad],
        ["Domicilio de cultivo", l.cultivo_domicilio],
        ["Médico", l.medico],
        ["Matrícula", l.matricula],
      ]),
    },
    {
      title: "Datos clínicos",
      rows: keep([
        ["Diagnóstico", l.diagnostico],
        ["Síntomas", l.sintomas],
        ["Tratamiento", l.tratamiento],
        ["Producto", l.producto],
      ]),
    },
    {
      title: "En la asociación",
      rows: keep([
        ["N° de legajo", l.numero],
        ["Fecha de alta", iso(m.joined_at)],
      ]),
    },
  ].filter((s) => s.rows.length > 0);

  let hasDj = false;
  if (m.source_lead_id) {
    const { data: lead } = await db.from("leads").select("dj_firma,dj_texto").eq("id", m.source_lead_id).maybeSingle();
    hasDj = !!(lead?.dj_firma && lead.dj_texto);
  }
  const docs = DOCS.filter((d) => (d.kind === "legajo" ? true : d.kind === "dj" ? hasDj : files.some((f) => f.kind === d.kind))).map(({ kind, label: lb, hint }) => ({ kind, label: lb, hint }));
  return { sections, docs };
}
