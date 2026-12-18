"use client";

import { SendLeadToOnboardingButton } from "@/components/admin/incorporacion/send-button";
import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Circle, Download, FileText, Loader2, Pencil, Trash2, X } from "lucide-react";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { WhatsappPlantillasButton } from "@/components/admin/whatsapp-plantillas";
import { cn } from "@/lib/utils";
import {
  addLeadNote,
  assignLead,
  getLeadDetail,
  getLeadDrawerData,
  setLeadStatus,
  type LeadDetail,
} from "@/app/admin/leads-lista/actions";
import { Select } from "@/components/admin/ui/select";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { LeadEditForm } from "./lead-edit-form";
import { DeleteLeadDialog } from "./delete-lead-dialog";
import { ConvertDialog } from "@/components/admin/socios/convert-dialog";
import { convertCta } from "@/lib/socios/convert-cta";
import { canSetLeadStatus, LEAD_STATUSES } from "@/lib/leads/status";
import { channelLabel, displayName, profileName, statusLabel } from "@/lib/leads/labels";
import { describeEvent } from "@/lib/leads/timeline";

const field =
  "w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900 disabled:opacity-50";

const dt = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" });
const fmt = (iso: string) => dt.format(new Date(iso));

type Tab = "resumen" | "datos" | "docs" | "notas";
const TABS: { key: Tab; label: string }[] = [
  { key: "resumen", label: "Resumen" },
  { key: "datos", label: "Datos" },
  { key: "docs", label: "Documentos" },
  { key: "notas", label: "Notas" },
];
const STEPS = ["Recibida", "En seguimiento", "Socio"] as const;
/** Paso de la línea de tiempo según el estado del lead (los estados del bot cuentan como «Recibida»). */
const stepOf = (status: string, converted: boolean) => (converted || status === "socio" ? 2 : status === "en_seguimiento" ? 1 : 0);

type Users = { id: string; full_name: string | null }[];
type DrawerData = { detail: LeadDetail | null; users: Users };

// Caché corto del detalle: el hover sobre la fila lo precarga, así el drawer abre al instante.
const CACHE_TTL_MS = 30_000;
const drawerCache = new Map<string, { at: number; p: Promise<DrawerData> }>();

const CONSENT_MOTIVOS: Record<string, string> = {
  nombre_distinto: "el nombre no coincide",
  dni_distinto: "el DNI no coincide",
  nombre_y_dni_distintos: "ni el nombre ni el DNI coinciden",
  dni_no_encontrado: "no se encontró el DNI en el documento",
  no_parece_consentimiento: "el archivo no parece un consentimiento",
  no_legible: "no se pudo leer con claridad",
};
/** Resultado del cruce del consentimiento contra el nombre y el DNI del formulario. */
function consentCheckLabel(c: { status: string; motivo?: string }): string {
  if (c.status === "coincide") return "Coincide con el nombre y el DNI del formulario";
  const why = c.motivo ? CONSENT_MOTIVOS[c.motivo] : undefined;
  return `${c.status === "no_coincide" ? "Revisar a mano: no coincide" : "Sin verificar: revisar a mano"}${why ? ` (${why})` : ""}`;
}

export function prefetchLeadDrawer(leadId: string): Promise<DrawerData> {
  const hit = drawerCache.get(leadId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.p;
  const p = getLeadDrawerData(leadId);
  p.catch(() => drawerCache.delete(leadId));
  drawerCache.set(leadId, { at: Date.now(), p });
  return p;
}

export function LeadDrawer({
  leadId,
  onClose,
  onDeleted,
  isAdmin = false,
}: {
  leadId: string;
  onClose: () => void;
  /** Si se pasa, el padre anima la salida de la fila y refresca él mismo. */
  onDeleted?: (id: string) => void;
  /** Solo admin puede eliminar leads. */
  isAdmin?: boolean;
}) {
  const [detail, setDetail] = useState<LeadDetail | null>(null);
  const [users, setUsers] = useState<Users>([]);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [note, setNote] = useState("");
  const [convertOpen, setConvertOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<Tab>("resumen");
  const [now] = useState(() => Date.now());
  const reduce = useReducedMotion();

  const load = useCallback(async () => {
    drawerCache.delete(leadId); // tras una mutación el caché queda viejo
    try {
      const d = await getLeadDetail(leadId);
      setDetail(d);
      setLoadError(false);
    } catch (e) {
      console.error("[lead-drawer] load falló", e);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    let alive = true;
    prefetchLeadDrawer(leadId)
      .then(({ detail: d, users: u }) => {
        if (!alive) return;
        setDetail(d);
        setUsers(u);
      })
      .catch((e) => {
        console.error("[lead-drawer] carga inicial falló", e);
        if (alive) setLoadError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [leadId]);

  function run(action: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    setMsg(null);
    start(async () => {
      const res = await action();
      if (res.ok) {
        setMsg({ ok: true, text: okText });
        await load();
        router.refresh();
      } else {
        setMsg({ ok: false, text: res.error ?? "No se pudo completar la acción." });
      }
    });
  }

  const userNames = Object.fromEntries(users.map((u) => [u.id, u.full_name]));
  const converted = !!detail?.converted_member_id;
  const cta = detail
    ? convertCta({ id: "", lead_id: detail.id, converted_member_id: detail.converted_member_id })
    : { kind: "none" as const };

  const primary = "inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60";
  const check = detail?.consentimiento_doc?.check;
  const signed = !!(detail?.dj_firma && detail.dj_firmada_at);
  const name = detail ? displayName(detail.contact) : "Lead";
  const days = detail ? Math.max(0, Math.floor((now - Date.parse(detail.created_at)) / 86_400_000)) : 0;

  // Lo único que hay que hacer ahora, según en qué punto está la solicitud.
  let next: { title: string; hint?: string; action?: ReactNode } | null = null;
  if (detail) {
    if (converted && cta.kind === "view") {
      next = { title: "Ya es socio", hint: "La solicitud está cerrada.", action: <Link href={`/admin/socios/${cta.memberId}`} className={primary}>Ver socio</Link> };
    } else if (detail.status === "fuera") {
      next = { title: "Solicitud fuera del circuito", hint: "Cambiá el estado en «Notas» si la persona retoma el trámite." };
    } else if (detail.channel_source === "consulta") {
      next = { title: "Responder la consulta", hint: "Es una consulta suelta, no una solicitud de asociación. Respondela y, si quiere asociarse, pasale el enlace a /asociarme.", action: <WhatsappPlantillasButton phone={detail.contact?.phone} nombre={name} label="Escribirle por WhatsApp" /> };
    } else if (!signed) {
      next = { title: "Falta la declaración jurada", hint: "Escribile a la persona para que complete y firme su solicitud.", action: <WhatsappPlantillasButton phone={detail.contact?.phone} nombre={name} label="Escribirle por WhatsApp" /> };
    } else if (check && check.status !== "coincide") {
      next = { title: "Revisá el consentimiento a mano", hint: consentCheckLabel(check), action: <button type="button" onClick={() => setTab("docs")} className={primary}>Ver documentos</button> };
    } else if (cta.kind === "convert") {
      next = {
        title: "Solicitud firmada: lista para avanzar",
        hint: "Convertila en socio o mandala a Incorporaciones para armar el legajo.",
        action: (
          <>
            <button type="button" onClick={() => setConvertOpen(true)} className={primary}>Convertir a socio</button>
            <SendLeadToOnboardingButton key={detail.id} leadId={detail.id} />
          </>
        ),
      };
    }
  }

  const checks = detail
    ? [
        { key: "dj", label: "Declaración jurada", value: signed ? "Firmada" : "Pendiente", ok: signed, to: "docs" as Tab },
        {
          key: "consent",
          label: "Consentimiento",
          value: !detail.consentimiento_doc ? "Sin subir" : check?.status === "coincide" ? "Verificado" : "Revisar",
          ok: !!detail.consentimiento_doc && check?.status === "coincide",
          to: "docs" as Tab,
        },
        { key: "dni", label: "DNI y domicilio", value: detail.dni && detail.domicilio ? "Cargados" : "Faltan", ok: !!(detail.dni && detail.domicilio), to: "datos" as Tab },
        { key: "medico", label: "Médico y diagnóstico", value: detail.medico_tratante && detail.diagnostico ? "Cargados" : "Faltan", ok: !!(detail.medico_tratante && detail.diagnostico), to: "datos" as Tab },
      ]
    : [];

  const dl = "grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm";

  return (
    <>
      <AnimatedModal onClose={onClose} label={`Solicitud de ${name}`} maxWidth="max-w-2xl" busy={convertOpen || deleteOpen || pending}>
        {(close) => (
          <div className="flex min-h-full flex-col">
            {/* Encabezado fijo: quién es y en qué paso está. */}
            <header className="sticky top-0 z-20 space-y-3 border-b border-neutral-100 bg-white/95 px-6 pt-5 pb-3 backdrop-blur">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-semibold">{name}</h2>
                  {detail && (
                    <p className="mt-0.5 text-sm text-neutral-600">
                      {detail.contact?.phone || "Sin teléfono"} · {channelLabel(detail.channel_source)} · hace {days} d · {statusLabel(detail.status)}
                    </p>
                  )}
                </div>
                <button type="button" onClick={() => close()} aria-label="Cerrar" className="rounded-md p-1.5 hover:bg-neutral-100">
                  <X className="size-4" />
                </button>
              </div>
              {detail && !editing && detail.status !== "fuera" && (
                <ol className="flex items-center gap-1.5 text-[11px]" aria-label="Pasos de la solicitud">
                  {STEPS.map((label, i) => {
                    const cur = stepOf(detail.status, converted);
                    return (
                      <li key={label} className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className={cn("h-1.5 rounded-full", i < cur ? "bg-emerald-600" : i === cur ? "bg-neutral-900" : "bg-neutral-200")} />
                        <span className={cn("truncate whitespace-nowrap", i === cur ? "font-medium text-neutral-900" : "text-neutral-400")}>{label}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </header>

            {loading ? (
              <div className="flex justify-center py-10">
                <Loader2 className="size-5 animate-spin text-neutral-400" />
              </div>
            ) : loadError ? (
              <p role="alert" className="p-6 text-sm text-red-700">No se pudo cargar la solicitud. Probá de nuevo.</p>
            ) : !detail ? (
              <p className="p-6 text-sm text-neutral-600">No se encontró la solicitud.</p>
            ) : editing ? (
              <LeadEditForm
                detail={detail}
                onCancel={() => setEditing(false)}
                onSaved={async () => {
                  setEditing(false);
                  setToast("¡Lead actualizado!");
                  await load();
                  router.refresh();
                }}
              />
            ) : (
              <>
                <div className="flex-1 space-y-5 px-6 py-5 text-sm">
                  <p aria-live="polite" role="status" className={cn(msg ? "" : "sr-only", msg?.ok ? "text-emerald-700" : "text-red-700")}>{msg?.text}</p>

                  {next && (
                    <section aria-label="Qué hay que hacer ahora" className="space-y-3 rounded-2xl border border-neutral-900/10 bg-neutral-50 p-4">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Qué hay que hacer ahora</p>
                        <p className="mt-1 text-base font-semibold">{next.title}</p>
                        {next.hint && <p className="mt-0.5 text-sm text-neutral-600">{next.hint}</p>}
                      </div>
                      {next.action && <div className="flex flex-wrap items-center gap-2">{next.action}</div>}
                    </section>
                  )}

                  <div role="tablist" aria-label="Secciones de la solicitud" className="flex gap-1 border-b border-neutral-200">
                    {TABS.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => setTab(t.key)}
                        className={cn("relative px-3 py-2 text-sm font-medium transition-colors", tab === t.key ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800")}
                      >
                        {t.label}
                        {tab === t.key && <motion.span layoutId="lead-tab" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-neutral-900" />}
                      </button>
                    ))}
                  </div>

                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={tab}
                      role="tabpanel"
                      initial={{ opacity: 0, y: reduce ? 0 : 8 }}
                      animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      className="space-y-5"
                    >
                      {tab === "resumen" && (
                        <ul className="grid gap-2 sm:grid-cols-2">
                          {checks.map((c) => (
                            <li key={c.key}>
                              <button
                                type="button"
                                onClick={() => setTab(c.to)}
                                className={cn("flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm hover:border-neutral-400", c.ok ? "border-emerald-200 bg-emerald-50" : "border-neutral-200 bg-white")}
                              >
                                {c.ok ? <Check className="size-4 shrink-0 text-emerald-700" aria-hidden /> : <Circle className="size-4 shrink-0 text-amber-600" aria-hidden />}
                                <span className="min-w-0 flex-1 truncate font-medium">{c.label}</span>
                                <span className={cn("text-xs", c.ok ? "text-emerald-800" : "text-neutral-500")}>{c.value}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      {tab === "datos" && (
                        <>
                          <section className="space-y-2">
                            <h3 className="font-medium">Contacto</h3>
                            <dl className={dl}>
                              <dt className="text-neutral-600">Teléfono</dt>
                              <dd>{detail.contact?.phone || "—"}</dd>
                              <dt className="text-neutral-600">Email</dt>
                              <dd className="break-all">{detail.contact?.email || "—"}</dd>
                              <dt className="text-neutral-600">Canal</dt>
                              <dd>{channelLabel(detail.channel_source)}</dd>
                              <dt className="text-neutral-600">Recibida</dt>
                              <dd>{fmt(detail.created_at)}</dd>
                            </dl>
                          </section>
                          <section className="space-y-2">
                            <h3 className="font-medium">Datos REPROCANN</h3>
                            <dl className={dl}>
                              <dt className="text-neutral-600">Código vinculación</dt>
                              <dd className="break-all">{detail.codigo_vinculacion || "—"}</dd>
                              <dt className="text-neutral-600">DNI</dt>
                              <dd>{detail.dni || "—"}</dd>
                              <dt className="text-neutral-600">Edad</dt>
                              <dd>{detail.edad ?? "—"}</dd>
                              <dt className="text-neutral-600">Domicilio</dt>
                              <dd>{[detail.domicilio, detail.localidad, detail.provincia].filter(Boolean).join(", ") || "—"}</dd>
                              <dt className="text-neutral-600">Médico tratante</dt>
                              <dd>
                                {detail.medico_tratante || "—"}
                                {detail.medico_matricula ? ` · Mat. ${detail.medico_matricula}` : ""}
                              </dd>
                              <dt className="text-neutral-600">Diagnóstico</dt>
                              <dd className="whitespace-pre-wrap">{detail.diagnostico || "—"}</dd>
                            </dl>
                          </section>
                        </>
                      )}

                      {tab === "docs" && (
                        <>
                          <section className="space-y-2 rounded-xl border border-neutral-200 p-4">
                            <h3 className="font-medium">Consentimiento informado</h3>
                            {detail.consentimiento_doc ? (
                              <>
                                <a
                                  href={`/admin/leads/${detail.id}/consentimiento`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100"
                                >
                                  <FileText className="size-3.5" aria-hidden="true" />
                                  Ver documento{detail.consentimiento_doc.name ? ` (${detail.consentimiento_doc.name})` : ""}
                                </a>
                                {check && (
                                  <p className={`text-xs ${check.status === "coincide" ? "text-emerald-700" : "text-amber-700"}`}>{consentCheckLabel(check)}</p>
                                )}
                              </>
                            ) : (
                              <p className="text-neutral-600">Todavía no lo subió.</p>
                            )}
                          </section>
                          <section className="space-y-2 rounded-xl border border-neutral-200 p-4">
                            <h3 className="font-medium">Declaración jurada</h3>
                            {signed && detail.dj_firma ? (
                              <div className="space-y-2">
                                <p className="text-emerald-700">✓ Firmada el {fmt(detail.dj_firmada_at!)}</p>
                                <div className="flex flex-wrap gap-2">
                                  <a
                                    href={`/admin/leads/${detail.id}/declaracion`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
                                  >
                                    <FileText className="size-3.5" aria-hidden="true" />
                                    Visualizar declaración jurada
                                  </a>
                                  <a
                                    href={`/admin/leads/${detail.id}/declaracion?descargar=1`}
                                    download
                                    className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100"
                                  >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    Descargar PDF
                                  </a>
                                </div>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={detail.dj_firma} alt="Firma del paciente" className="h-16 rounded border border-neutral-200 bg-white p-1" />
                                {detail.dj_version && <p className="text-xs text-neutral-500">Versión del texto: {detail.dj_version}</p>}
                              </div>
                            ) : (
                              <p className="text-neutral-600">Sin firmar.</p>
                            )}
                          </section>
                          {/* La nota de solicitud de membresía se firma online en el paso Documentos (tabla lead_firmas). */}
                          <section className="space-y-2 rounded-xl border border-neutral-200 p-4">
                            <h3 className="font-medium">Solicitud de membresía</h3>
                            {detail.solicitud_firmada_at ? (
                              <div className="space-y-2">
                                <p className="text-emerald-700">✓ Firmada el {fmt(detail.solicitud_firmada_at)}</p>
                                <div className="flex flex-wrap gap-2">
                                  <a
                                    href={`/admin/leads/${detail.id}/solicitud`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
                                  >
                                    <FileText className="size-3.5" aria-hidden="true" />
                                    Visualizar solicitud de membresía
                                  </a>
                                  <a
                                    href={`/admin/leads/${detail.id}/solicitud?descargar=1`}
                                    download
                                    className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100"
                                  >
                                    <Download className="size-3.5" aria-hidden="true" />
                                    Descargar PDF
                                  </a>
                                </div>
                              </div>
                            ) : (
                              <p className="text-neutral-600">Sin firmar.</p>
                            )}
                          </section>
                        </>
                      )}

                      {tab === "notas" && (
                        <>
                          {detail.notes && (
                            <section>
                              <h3 className="mb-1 font-medium">Notas del formulario</h3>
                              <p className="whitespace-pre-wrap rounded-md bg-neutral-50 p-2 text-neutral-800">{detail.notes}</p>
                            </section>
                          )}
                          <section className="grid gap-4 sm:grid-cols-2">
                            <div>
                              <label htmlFor="lead-status" className="mb-1 block font-medium">Estado</label>
                              <Select
                                id="lead-status"
                                value={detail.status}
                                disabled={pending || converted}
                                onChange={(v) => run(() => setLeadStatus(detail.id, v), "Estado actualizado.")}
                                options={LEAD_STATUSES.filter((st) => st === detail.status || canSetLeadStatus(detail.status, st, { converted })).map((st) => ({ value: st, label: statusLabel(st) }))}
                              />
                            </div>
                            <div>
                              <label htmlFor="lead-assignee" className="mb-1 block font-medium">Asignado a</label>
                              <Select
                                id="lead-assignee"
                                value={detail.assignee?.id ?? ""}
                                disabled={pending}
                                onChange={(v) => run(() => assignLead(detail.id, v || null), "Asignación actualizada.")}
                                options={[{ value: "", label: "Sin asignar" }, ...users.map((u) => ({ value: u.id, label: profileName(u) }))]}
                              />
                            </div>
                          </section>
                          <section>
                            <h3 className="mb-1 font-medium">Historial</h3>
                            <form
                              className="mb-3 flex gap-2"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const text = note.trim();
                                if (!text) return;
                                run(async () => {
                                  const r = await addLeadNote(detail.id, text);
                                  if (r.ok) setNote("");
                                  return r;
                                }, "Nota agregada.");
                              }}
                            >
                              <label htmlFor="lead-note" className="sr-only">Agregar nota</label>
                              <input id="lead-note" className={field} placeholder="Agregar nota" value={note} maxLength={2000} disabled={pending} onChange={(e) => setNote(e.target.value)} />
                              <button type="submit" disabled={pending || !note.trim()} className="rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-50">
                                Guardar
                              </button>
                            </form>
                            {detail.events.length === 0 ? (
                              <p className="text-neutral-600">Todavía no hay actividad.</p>
                            ) : (
                              <ol className="space-y-2 border-l border-neutral-200 pl-3">
                                {detail.events.map((ev, i) => {
                                  const { title, body } = describeEvent(ev, userNames);
                                  return (
                                    <li key={i}>
                                      <p className="font-medium">{title}</p>
                                      {body && <p className="whitespace-pre-wrap text-neutral-800">{body}</p>}
                                      <p className="text-xs text-neutral-600">{profileName(ev.actor)} · {fmt(ev.created_at)}</p>
                                    </li>
                                  );
                                })}
                              </ol>
                            )}
                          </section>
                        </>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Pie fijo: contacto y salida, siempre a mano. */}
                <footer className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 border-t border-neutral-100 bg-white/95 px-6 py-3 backdrop-blur">
                  <WhatsappPlantillasButton phone={detail.contact?.phone} nombre={name} label="Escribirle por WhatsApp" />
                  <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 px-3 py-1.5 text-sm hover:bg-neutral-50">
                    <Pencil className="size-3.5" aria-hidden="true" /> Editar
                  </button>
                  {isAdmin && !converted && (
                    <button type="button" onClick={() => setDeleteOpen(true)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
                      <Trash2 className="size-4" aria-hidden="true" /> Eliminar
                    </button>
                  )}
                </footer>
              </>
            )}
          </div>
        )}
      </AnimatedModal>
      {deleteOpen && detail && (
        <DeleteLeadDialog
          leadId={detail.id}
          name={displayName(detail.contact)}
          hasSignedDj={!!detail.dj_firma}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => {
            drawerCache.delete(detail.id);
            setDeleteOpen(false);
            if (onDeleted) onDeleted(detail.id);
            else {
              router.refresh();
              onClose();
            }
          }}
        />
      )}
      <SuccessModal open={toast !== null} onClose={() => setToast(null)} message={toast ?? ""} duration={1800} />
      {convertOpen && cta.kind === "convert" && cta.leadId && (
        <ConvertDialog leadId={cta.leadId} onClose={() => setConvertOpen(false)} />
      )}
    </>
  );
}
