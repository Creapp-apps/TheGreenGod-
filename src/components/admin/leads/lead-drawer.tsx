"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import {
  addLeadNote,
  assignLead,
  getAssignableUsers,
  getLeadDetail,
  setLeadStatus,
  type LeadDetail,
} from "@/app/admin/leads-lista/actions";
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

export function LeadDrawer({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const [detail, setDetail] = useState<LeadDetail | null>(null);
  const [users, setUsers] = useState<Users>([]);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [note, setNote] = useState("");
  const [convertOpen, setConvertOpen] = useState(false);
  const [pending, start] = useTransition();
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<Element | null>(null);

  const load = useCallback(async () => {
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
    Promise.all([getLeadDetail(leadId), getAssignableUsers()])
      .then(([d, u]) => {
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
    if (convertOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, convertOpen]);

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
    ? convertCta({ lead_id: detail.id, converted_member_id: detail.converted_member_id })
    : { kind: "none" as const };

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Detalle del lead"
        tabIndex={-1}
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col overflow-y-auto bg-white shadow-xl outline-none"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 p-4">
          <h2 className="text-lg font-semibold">
            {detail ? displayName(detail.contact) : "Lead"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-md p-1 hover:bg-neutral-100"
          >
            <X className="size-4" />
          </button>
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
              detail.numero_tramite ||
              detail.dni ||
              detail.edad != null) && (
              <section>
                <h3 className="mb-1 font-medium">Datos REPROCANN</h3>
                <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5">
                  <dt className="text-neutral-600">Código vinculación</dt>
                  <dd className="break-all">{detail.codigo_vinculacion || "—"}</dd>
                  <dt className="text-neutral-600">Número de trámite</dt>
                  <dd className="break-all">{detail.numero_tramite || "—"}</dd>
                  <dt className="text-neutral-600">DNI</dt>
                  <dd>{detail.dni || "—"}</dd>
                  <dt className="text-neutral-600">Edad</dt>
                  <dd>{detail.edad ?? "—"}</dd>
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
                <select
                  id="lead-status"
                  className={field}
                  value={detail.status}
                  disabled={pending || converted}
                  onChange={(e) =>
                    run(() => setLeadStatus(detail.id, e.target.value), "Estado actualizado.")
                  }
                >
                  {LEAD_STATUSES.filter(
                    (s) => s === detail.status || canSetLeadStatus(detail.status, s, { converted }),
                  ).map((s) => (
                    <option key={s} value={s}>{statusLabel(s)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="lead-assignee" className="mb-1 block font-medium">Asignado a</label>
                <select
                  id="lead-assignee"
                  className={field}
                  value={detail.assignee?.id ?? ""}
                  disabled={pending}
                  onChange={(e) =>
                    run(() => assignLead(detail.id, e.target.value || null), "Asignación actualizada.")
                  }
                >
                  <option value="">Sin asignar</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{profileName(u)}</option>
                  ))}
                </select>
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
      {convertOpen && cta.kind === "convert" && (
        <ConvertDialog leadId={cta.leadId} onClose={() => setConvertOpen(false)} />
      )}
    </>
  );
}
