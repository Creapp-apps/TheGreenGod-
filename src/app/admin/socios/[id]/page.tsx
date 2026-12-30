import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getMember, setMemberStatus, updateMember, type MemberDetail, type MemberInput } from "../actions";
import { getCaseForContact } from "../../expedientes/actions";
import { CasePanel } from "@/components/admin/expedientes/case-panel";
import { CaseStatusBadge } from "@/components/admin/expedientes/cases-table";
import { getTenantDb } from "@/lib/tenant/db";
import { Suspense } from "react";
import { getClinicalFile, getDocumentVars } from "../../clinica/actions";
import { ClinicalTab } from "@/components/admin/clinica/clinical-tab";
import { DocumentsTab } from "@/components/admin/clinica/documents-tab";
import { getClubTz } from "@/lib/time/zone";
import { todayInTz } from "@/lib/expedientes/dates";
import { ArrowLeft, FileDown, Mail, MapPin, MessageSquare, Phone, Plus } from "lucide-react";
import { NavVeil } from "@/components/admin/ui/nav-veil";
import { MemberTabs } from "@/components/admin/socios/member-tabs";
import { MemberFilesPanel } from "@/components/admin/socios/member-files-panel";
import { RequiredDocs } from "@/components/admin/socios/required-docs";
import { getFirmasStatus } from "@/lib/socios/firmas-status";
import { MemberNotesPanel } from "@/components/admin/socios/member-notes-panel";
import { getMemberExtras } from "../extras-actions";
import { Bar } from "@/components/admin/ui/skeleton";
import { initialsOf } from "@/components/admin/socios/members-table";
import { WhatsappPlantillasButton } from "@/components/admin/whatsapp-plantillas";
import { TreatingDoctor } from "@/components/admin/socios/treating-doctor";
import { listDoctors } from "../../medicos/actions";
import { MemberActions } from "@/components/admin/socios/member-actions";
import { canProfile, requireAnyPermission } from "@/lib/auth/roles";
import { MemberForm } from "@/components/admin/socios/member-form";
import {
  StatusBadge,
  formatDate,
  formatFee,
} from "@/components/admin/socios/members-table";

export const dynamic = "force-dynamic";

function Row({ k, v }: { k: React.ReactNode; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="text-neutral-500">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}

function ageOf(iso: string | null): number | null {
  return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / (365.25 * 24 * 3600 * 1000)) : null;
}

export default async function SocioDetallePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; tab?: string }>;
}) {
  const profile = await requireAnyPermission("socios.todos", "socios.propios");
  const canEdit = canProfile(profile, "socios.editar");
  const canDelete = canProfile(profile, "eliminar");
  const { id } = await params;
  const { error, tab: tabParam } = await searchParams;
  const m = await getMember(id);
  const doctors = (await listDoctors().catch(() => [])).map((d) => ({ id: d.id, full_name: d.full_name, active: d.active }));
  if (!m) notFound();

  async function onSubmit(values: MemberInput) {
    "use server";
    return updateMember(id, values);
  }
  async function toggleStatus() {
    "use server";
    const res = await setMemberStatus(id, m!.status === "inactivo" ? "activo" : "inactivo");
    if (res === "cupo_socios") redirect(`/admin/socios/${id}?error=cupo_socios`);
  }

  const canCreateCase = canProfile(profile, "expedientes.todos");

  const canClinical = canProfile(profile, "clinica.leer");
  const TAB_KEYS = ["reprocann", ...(canClinical ? ["clinica"] : []), "documentos", "turnos", "cuotas", "notas", ...(canEdit ? ["editar"] : [])];
  const tab = TAB_KEYS.find((k) => k === tabParam) ?? (canClinical ? "clinica" : "reprocann");

  const age = ageOf(m.birth_date);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/admin/socios" aria-label="Volver a Socios" className="grid size-10 place-items-center rounded-xl bg-white shadow-sm transition hover:bg-neutral-100">
            <ArrowLeft className="size-4" />
            <NavVeil />
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Ficha de socio</h1>
        </div>
      </div>

      {error === "cupo_socios" && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          Llegaste al cupo de socios de tu plan. Pedí una ampliación a MiONG.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
        <aside className="space-y-4 rounded-3xl border border-neutral-200/70 bg-white p-6 shadow-sm">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="grid size-24 place-items-center rounded-full bg-neutral-100 text-3xl font-semibold text-neutral-700 ring-4 ring-neutral-200/60">
              {initialsOf(m.first_name, m.last_name)}
            </span>
            <h2 className="text-lg font-semibold">
              {m.first_name} {m.last_name}
            </h2>
            {age !== null && <p className="text-sm text-neutral-500">{age} años</p>}
            <StatusBadge status={m.status} />
          </div>

          <dl className="divide-y divide-neutral-100 border-t border-neutral-100 pt-2">
            <div className="pb-1.5">
              <Row k="DNI" v={m.dni} />
              <Row k="Nacimiento" v={formatDate(m.birth_date)} />
              <Row k="Alta" v={formatDate(m.joined_at)} />
            </div>
            <div className="py-1.5">
              <Row k={<span className="inline-flex items-center gap-1.5"><Phone className="size-3.5" />Teléfono</span>} v={<span className="inline-flex items-center gap-2">{m.contact?.phone ?? "—"}<WhatsappPlantillasButton phone={m.contact?.phone} nombre={m.first_name} compact label="Escribir por WhatsApp" /></span>} />
              <Row k={<span className="inline-flex items-center gap-1.5"><Mail className="size-3.5" />Email</span>} v={<span className="break-all">{m.contact?.email ?? "—"}</span>} />
              <Row k={<span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5" />Dirección</span>} v={[m.address, m.province].filter(Boolean).join(", ") || "—"} />
            </div>
            <TreatingDoctor memberId={m.id} current={m.treating_doctor_id ?? null} doctors={doctors} canEdit={canEdit} />
            <div className="pt-1.5">
              <Row k="Cuota" v={formatFee(m.fee_amount, m.fee_period)} />
              <Row k="Próxima cuota" v={formatDate(m.next_due_date)} />
              <Row k="Cultivo activo" v={m.cultivation_active ? "Sí" : "No"} />
            </div>
          </dl>

          <a
            href={`/admin/legajo-socio/${id}?descargar=1`}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50 hover:text-neutral-900"
          >
            <FileDown className="size-4" aria-hidden="true" /> Descargar legajo (PDF)
          </a>

          {m.lead && (
            <Link
              href="/admin/leads"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 text-sm font-medium text-neutral-700 transition hover:bg-neutral-50 hover:text-neutral-900"
            >
              <MessageSquare className="size-4" aria-hidden="true" /> Ver conversación de origen
            </Link>
          )}

          {(canEdit || canDelete) && (
            <div className="flex flex-col gap-2 border-t border-neutral-100 pt-4">
              {canEdit && (
                <form action={toggleStatus}>
                  <button type="submit" className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-sm transition hover:bg-neutral-50">
                    {m.status === "inactivo" ? "Marcar como activo" : "Marcar como inactivo"}
                  </button>
                </form>
              )}
              <MemberActions
                canDelete={canDelete}
                memberId={id}
                name={`${m.first_name} ${m.last_name}`}
                redirectTo="/admin/socios"
                showEdit={false}
                block
              />
            </div>
          )}
        </aside>

        <div className="min-w-0 space-y-4">
          <MemberTabs memberId={id} current={tab} canEdit={canEdit} clinical={canClinical} />

          <section className="overflow-hidden rounded-2xl border border-neutral-200/70 bg-white p-6 shadow-sm">
            <Suspense key={tab} fallback={<TabSkeleton />}>
              <TabBody tab={tab} id={id} m={m} canEdit={canEdit} canClinical={canClinical} canCreateCase={canCreateCase} tenantId={profile.tenantId} onSubmit={onSubmit} />
            </Suspense>
          </section>
        </div>
      </div>
    </div>
  );
}

function TabSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-live="polite">
      <Bar className="h-5 w-44" />
      <Bar className="h-4 w-full" />
      <Bar className="h-4 w-4/5" />
      <Bar className="h-24 w-full" />
    </div>
  );
}

const fmtDT = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });
const money = (n: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" }).format(n);

/** Contenido de la pestaña activa: se resuelve aparte para mostrar el esqueleto al cambiar de sección. */
async function TabBody({
  tab,
  id,
  m,
  canEdit,
  canClinical,
  canCreateCase,
  tenantId,
  onSubmit,
}: {
  tab: string;
  id: string;
  m: MemberDetail;
  canEdit: boolean;
  canClinical: boolean;
  canCreateCase: boolean;
  tenantId: string;
  onSubmit: (values: MemberInput) => Promise<{ ok: boolean; error?: string }>;
}) {
  const db = getTenantDb(tenantId);
  const reprocann = tab === "reprocann" && m.contact?.id ? await getCaseForContact(m.contact.id) : null;
  const turnos =
    tab === "turnos"
      ? (((await db
          .from("appointments")
          .select("id,starts_at,status,doctor:doctors(full_name)")
          .eq("contact_id", m.contact_id)
          .order("starts_at", { ascending: false })
          .limit(30)).data ?? []) as unknown as { id: string; starts_at: string; status: string; doctor: { full_name: string } | null }[])
      : [];
  const pagos =
    tab === "cuotas"
      ? (((await db.from("member_payments").select("id,period,amount,credit_applied,paid_on").eq("member_id", id).order("paid_on", { ascending: false }).limit(36)).data ??
          []) as { id: string; period: string; amount: number; credit_applied: number; paid_on: string }[])
      : [];

  const extras = tab === "documentos" || tab === "notas" || tab === "editar" ? await getMemberExtras(id) : null;
  const firmas = tab === "documentos" ? await getFirmasStatus(tenantId, m.source_lead_id ?? null) : null;
  const required = tab === "documentos" && extras && firmas ? <RequiredDocs memberId={id} files={extras.files} firmas={firmas} /> : null;

  if (tab === "clinica" || (tab === "documentos" && canClinical)) {
    const file = await getClinicalFile(id);
    if (!file) {
      return (
        <div className="tgg-tab-in space-y-6">
          {required}
          {tab === "documentos" && extras && <MemberFilesPanel memberId={id} files={extras.files} canWrite={extras.canWrite} legajoHref={canEdit ? `/admin/socios/${id}?tab=editar` : undefined} />}
          <p className="text-sm italic text-neutral-500">Esta persona todavía no figura entre tus pacientes. Se vincula al asignarle un turno o un trámite con vos.</p>
        </div>
      );
    }
    if (tab === "clinica") {
      const today = todayInTz(new Date(), await getClubTz());
      return (
        <div className="tgg-tab-in">
          <ClinicalTab memberId={id} file={file} today={today} />
        </div>
      );
    }
    const vars = file.canWrite ? await getDocumentVars(id) : null;
    return (
      <div className="tgg-tab-in space-y-8">
        {required}
        {extras && <MemberFilesPanel memberId={id} files={extras.files} canWrite={extras.canWrite} legajoHref={canEdit ? `/admin/socios/${id}?tab=editar` : undefined} />}
        <DocumentsTab memberId={id} file={file} vars={vars} />
      </div>
    );
  }

  if (tab === "documentos") {
    return (
      <div className="tgg-tab-in space-y-8">{required}{extras ? <MemberFilesPanel memberId={id} files={extras.files} canWrite={extras.canWrite} legajoHref={canEdit ? `/admin/socios/${id}?tab=editar` : undefined} /> : null}</div>
    );
  }

  return (
    <div className="tgg-tab-in">
            {tab === "reprocann" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-base font-semibold">Trámite REPROCANN</h2>
                  {reprocann && <CaseStatusBadge status={reprocann.status} />}
                </div>
                {reprocann ? (
                  <CasePanel c={reprocann} embedded />
                ) : (
                  <p className="text-sm italic text-neutral-500">
                    Todavía no tiene un trámite REPROCANN registrado.{" "}
                    {canCreateCase && (
                      <Link
                        href="/admin/expedientes/nuevo"
                        className="ml-1 inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-3 py-1.5 text-sm font-medium not-italic text-white shadow-sm transition hover:bg-neutral-800"
                      >
                        <Plus className="size-4" aria-hidden="true" /> Iniciar trámite
                      </Link>
                    )}
                  </p>
                )}
              </div>
            )}

            {tab === "turnos" && (
              <div className="space-y-3">
                <h2 className="text-base font-semibold">Turnos</h2>
                {turnos.length === 0 ? (
                  <p className="text-sm italic text-neutral-500">Sin turnos registrados.</p>
                ) : (
                  <ul className="divide-y divide-neutral-100">
                    {turnos.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <span className="font-medium">{fmtDT.format(new Date(t.starts_at))}</span>
                        <span className="text-neutral-500">{t.doctor?.full_name ?? "—"}</span>
                        <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs capitalize text-neutral-600">{t.status}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === "cuotas" && (
              <div className="space-y-3">
                <h2 className="text-base font-semibold">Cuotas pagadas</h2>
                {pagos.length === 0 ? (
                  <p className="text-sm italic text-neutral-500">Sin pagos registrados.</p>
                ) : (
                  <ul className="divide-y divide-neutral-100">
                    {pagos.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <span className="font-medium">{p.period}</span>
                        <span className="text-neutral-500">Pagado el {formatDate(p.paid_on)}</span>
                        <span className="text-right font-medium">
                          {money(Number(p.amount))}
                          {Number(p.credit_applied) > 0 ? (
                            <span className="block text-xs font-normal text-emerald-700">+ {money(Number(p.credit_applied))} de crédito del alta</span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {tab === "notas" && extras && (
              <MemberNotesPanel memberId={id} notes={extras.notes} legacyNote={extras.legacyNote} canWrite={extras.canWrite} />
            )}

            {tab === "editar" && canEdit && (
              <div className="space-y-3">
                <h2 className="text-base font-semibold">Editar información</h2>
                <MemberForm
                  mode="edicion"
                  onSubmit={onSubmit}
                  memberId={id}
                  files={extras?.files ?? []}
                  defaultValues={{
                    first_name: m.first_name,
                    last_name: m.last_name,
                    dni: m.dni,
                    birth_date: m.birth_date,
                    address: m.address,
                    province: m.province,
                    phone: m.contact?.phone ?? null,
                    email: m.contact?.email ?? null,
                    display_name: m.contact?.display_name ?? null,
                    fee_amount: m.fee_amount,
                    fee_period: m.fee_period,
                    next_due_date: m.next_due_date,
                    cultivation_active: m.cultivation_active,
                    notes: m.notes,
                    joined_at: m.joined_at,
                    legajo: m.legajo,
                  }}
                />
              </div>
            )}
    </div>
  );
}
