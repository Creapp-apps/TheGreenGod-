"use client";

import { SendLeadToOnboardingButton } from "@/components/admin/incorporacion/send-button";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, FileText, Loader2, Pencil, Trash2, X } from "lucide-react";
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

const CONSENT_LABEL: Record<string, string> = {
  privacy: "Privacidad",
  marketing: "Marketing",
  terms: "Términos",
};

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
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);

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

  // Foco: al abrir va al panel; al cerrar vuelve al elemento previo.
  useEffect(() => {
    restoreRef.current = document.activeElement;
    panelRef.current?.focus();
    return () => {
      (restoreRef.current as HTMLElement | null)?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (convertOpen || deleteOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector('[role="listbox"]')) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, convertOpen, deleteOpen]);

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

  return (
    <>
      <div
        className="tgg-backdrop-in fixed inset-0 z-40 bg-black/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Detalle del lead"
        tabIndex={-1}
        className="tgg-panel-in fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col overflow-y-auto bg-white shadow-xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 p-4">
          <h2 className="text-lg font-semibold">
            {detail ? displayName(detail.contact) : "Lead"}
          </h2>
          <div className="flex items-center gap-1">
            {detail && !editing && (
              <>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm hover:bg-neutral-100"
                >
                  <Pencil className="size-3.5" aria-hidden="true" />
                  Editar
                </button>
                {isAdmin && !converted && (
                  <button
                    type="button"
                    onClick={() => setDeleteOpen(true)}
                    className="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Eliminar
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="rounded-md p-1 hover:bg-neutral-100"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <p
          aria-live="polite"
          role="status"
          className={`px-4 text-sm ${msg ? "pt-3" : ""} ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}
        >
          {msg?.text}
        </p>

        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="size-5 animate-spin text-neutral-400" />
          </div>
        ) : loadError ? (
          <p role="alert" className="p-4 text-sm text-red-700">
            No se pudo cargar el lead. Probá de nuevo.
          </p>
        ) : !detail ? (
          <p className="p-4 text-sm text-neutral-600">No se encontró el lead.</p>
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
          <div className="space-y-5 p-4 text-sm">
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5">
              <dt className="text-neutral-600">Teléfono</dt>
              <dd>{detail.contact?.phone || "—"}</dd>
              <dt className="text-neutral-600">Email</dt>
              <dd className="break-all">{detail.contact?.email || "—"}</dd>
              <dt className="text-neutral-600">Canal</dt>
              <dd>{channelLabel(detail.channel_source)}</dd>
              <dt className="text-neutral-600">Clasificación</dt>
              <dd>{detail.classification || "—"}</dd>
              <dt className="text-neutral-600">Creado</dt>
              <dd>{fmt(detail.created_at)}</dd>
            </dl>

            {(detail.codigo_vinculacion ||
              detail.dni ||
              detail.edad != null ||
              detail.domicilio ||
              detail.medico_tratante ||
              detail.diagnostico ||
              detail.consentimiento_doc ||
              detail.dj_firma) && (
              <section>
                <h3 className="mb-1 font-medium">Datos REPROCANN</h3>
                <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5">
                  <dt className="text-neutral-600">Código vinculación</dt>
                  <dd className="break-all">{detail.codigo_vinculacion || "—"}</dd>
                  <dt className="text-neutral-600">DNI</dt>
                  <dd>{detail.dni || "—"}</dd>
                  <dt className="text-neutral-600">Edad</dt>
                  <dd>{detail.edad ?? "—"}</dd>
                  <dt className="text-neutral-600">Domicilio</dt>
                  <dd>
                    {[detail.domicilio, detail.localidad, detail.provincia].filter(Boolean).join(", ") || "—"}
                  </dd>
                  <dt className="text-neutral-600">Médico tratante</dt>
                  <dd>
                    {detail.medico_tratante || "—"}
                    {detail.medico_matricula ? ` · Mat. ${detail.medico_matricula}` : ""}
                  </dd>
                  <dt className="text-neutral-600">Diagnóstico</dt>
                  <dd className="whitespace-pre-wrap">{detail.diagnostico || "—"}</dd>
                  {detail.consentimiento_doc && (
                    <>
                      <dt className="text-neutral-600">Consentimiento informado</dt>
                      <dd>
                        <a
                          href={`/admin/leads/${detail.id}/consentimiento`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-1.5 text-xs font-medium hover:bg-neutral-100"
                        >
                          <FileText className="size-3.5" aria-hidden="true" />
                          Ver documento{detail.consentimiento_doc.name ? ` (${detail.consentimiento_doc.name})` : ""}
                        </a>
                        {detail.consentimiento_doc.check && (
                          <span className={`mt-1.5 block text-xs ${detail.consentimiento_doc.check.status === "coincide" ? "text-emerald-700" : "text-amber-700"}`}>
                            {consentCheckLabel(detail.consentimiento_doc.check)}
                          </span>
                        )}
                      </dd>
                    </>
                  )}
                  <dt className="text-neutral-600">Declaración jurada</dt>
                  <dd>
                    {detail.dj_firma && detail.dj_firmada_at ? (
                      <span className="block space-y-1">
                        <span className="block text-emerald-700">Firmada el {fmt(detail.dj_firmada_at)}</span>
                        <span className="flex flex-wrap gap-2 pt-1">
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
                        </span>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={detail.dj_firma}
                          alt="Firma del paciente"
                          className="h-16 rounded border border-neutral-200 bg-white p-1"
                        />
                        {detail.dj_version && (
                          <span className="block text-xs text-neutral-500">Versión del texto: {detail.dj_version}</span>
                        )}
                      </span>
                    ) : (
                      "Sin firmar"
                    )}
                  </dd>
                </dl>
              </section>
            )}

            {detail.notes && (
              <section>
                <h3 className="mb-1 font-medium">Notas del formulario</h3>
                <p className="whitespace-pre-wrap rounded-md bg-neutral-50 p-2 text-neutral-800">
                  {detail.notes}
                </p>
              </section>
            )}

            <section>
              <h3 className="mb-1 font-medium">Consentimientos</h3>
              {detail.consents.length === 0 ? (
                <p className="text-neutral-600">Sin consentimientos registrados.</p>
              ) : (
                <ul className="space-y-0.5">
                  {detail.consents.map((c, i) => (
                    <li key={i}>
                      {CONSENT_LABEL[c.kind] ?? c.kind}
                      <span className="text-neutral-600"> · {fmt(c.accepted_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-3">
              <div>
                <label htmlFor="lead-status" className="mb-1 block font-medium">Estado</label>
                <Select
                  id="lead-status"
                  value={detail.status}
                  disabled={pending || converted}
                  onChange={(v) => run(() => setLeadStatus(detail.id, v), "Estado actualizado.")}
                  options={LEAD_STATUSES.filter(
                    (st) => st === detail.status || canSetLeadStatus(detail.status, st, { converted }),
                  ).map((st) => ({ value: st, label: statusLabel(st) }))}
                />
              </div>
              <div>
                <label htmlFor="lead-assignee" className="mb-1 block font-medium">Asignado a</label>
                <Select
                  id="lead-assignee"
                  value={detail.assignee?.id ?? ""}
                  disabled={pending}
                  onChange={(v) => run(() => assignLead(detail.id, v || null), "Asignación actualizada.")}
                  options={[
                    { value: "", label: "Sin asignar" },
                    ...users.map((u) => ({ value: u.id, label: profileName(u) })),
                  ]}
                />
              </div>
              {cta.kind === "view" ? (
                <div className="flex items-center gap-3">
                  <button type="button" disabled className="rounded-md border border-neutral-300 px-3 py-1.5 opacity-50">
                    Convertir a socio
                  </button>
                  <Link href={`/admin/socios/${cta.memberId}`} className="underline">
                    Ver socio
                  </Link>
                </div>
              ) : cta.kind === "convert" ? (
                <button
                  type="button"
                  onClick={() => setConvertOpen(true)}
                  className="rounded-md bg-neutral-900 px-3 py-1.5 text-white hover:bg-neutral-800"
                >
                  Convertir a socio
                </button>
              ) : null}
              {cta.kind === "convert" && <SendLeadToOnboardingButton key={detail.id} leadId={detail.id} />}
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
                <input
                  id="lead-note"
                  className={field}
                  placeholder="Agregar nota"
                  value={note}
                  maxLength={2000}
                  disabled={pending}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={pending || !note.trim()}
                  className="rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-50"
                >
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
                        <p className="text-xs text-neutral-600">
                          {profileName(ev.actor)} · {fmt(ev.created_at)}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        )}
      </div>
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
