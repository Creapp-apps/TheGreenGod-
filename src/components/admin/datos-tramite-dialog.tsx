"use client";

import { useEffect, useState } from "react";
import { Check, Copy, FileDown, Loader2, Pencil } from "lucide-react";
import { cargarListaTramite, getDatosTramite, guardarDatoTramite } from "@/app/admin/conversation-actions";
import type { DatosTramite } from "@/lib/asociacion/datos-tramite";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";

/** Lo que la persona ya cargó en el bot y lo que falta (para pedírselo por privado o iniciar un alta manual). */
export function DatosTramiteDialog({ conversationId, name, onClose }: { conversationId: string; name: string; onClose: () => void }) {
  const [datos, setDatos] = useState<DatosTramite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Edición de un dato: se valida igual que en el bot (mismo mensaje de error).
  const [editing, setEditing] = useState<{ paso: string; value: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Pegar de una vez la lista que la persona mandó por el chat.
  const [lista, setLista] = useState<string | null>(null);
  const [listaErrores, setListaErrores] = useState<string[]>([]);
  const [loadingLista, setLoadingLista] = useState(false);

  async function cargarLista() {
    if (lista === null) return;
    setLoadingLista(true);
    setListaErrores([]);
    const r = await cargarListaTramite(conversationId, lista).catch(() => null);
    setLoadingLista(false);
    if (!r) return setListaErrores(["No se pudieron cargar los datos."]);
    if (!r.ok) return setListaErrores([r.error]);
    setDatos(r.datos);
    setError(null);
    setListaErrores(r.errores);
    if (r.errores.length === 0) setLista(null);
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    setEditError(null);
    const r = await guardarDatoTramite(conversationId, editing.paso, editing.value).catch(() => null);
    setSaving(false);
    if (!r) return setEditError("No se pudo guardar el dato.");
    if (!r.ok) return setEditError(r.error);
    setDatos(r.datos);
    setEditing(null);
  }

  useEffect(() => {
    let alive = true;
    getDatosTramite(conversationId)
      .then((r) => {
        if (!alive) return;
        if (r.ok) setDatos(r.datos);
        else setError(r.error);
      })
      .catch(() => alive && setError("No se pudieron leer los datos."));
    return () => {
      alive = false;
    };
  }, [conversationId]);

  async function copy() {
    if (!datos) return;
    try {
      await navigator.clipboard.writeText(datos.texto);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("No se pudo copiar. Seleccioná el texto a mano.");
    }
  }

  return (
    <AnimatedModal onClose={onClose} label={`Datos del trámite de ${name}`}>
      {(close) => (
        <div className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-semibold">Datos del trámite de {name}</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Lo que la persona ya cargó en el bot. Si no lo completa, podés pedirle lo que falta por privado.
            </p>
          </div>
          {!datos && !error && (
            <p className="flex items-center gap-2 text-sm text-neutral-500">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Cargando…
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          {datos && (
            <>
              <p className="text-xs font-medium text-neutral-500">
                {datos.completos} de {datos.total} datos cargados
              </p>
              {lista === null ? (
                <button type="button" onClick={() => setLista("")} className="text-sm underline hover:text-neutral-900">
                  Pegar la lista que mandó la persona
                </button>
              ) : (
                <div className="space-y-2 rounded-md border border-neutral-200 p-3">
                  <p className="text-xs text-neutral-600">Pegá el mensaje con los datos (un «Rótulo: valor» por línea). Se leen y validan igual que en el bot.</p>
                  <textarea
                    autoFocus
                    rows={8}
                    value={lista}
                    onChange={(e) => setLista(e.target.value)}
                    aria-label="Lista de datos"
                    className="w-full rounded-md border border-neutral-300 px-2 py-1.5 text-sm"
                  />
                  {listaErrores.length > 0 && (
                    <ul role="alert" className="list-disc space-y-0.5 pl-4 text-xs text-red-700">
                      {listaErrores.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  )}
                  <span className="flex gap-2">
                    <button type="button" onClick={cargarLista} disabled={loadingLista || !lista.trim()} className="flex items-center gap-1 rounded bg-emerald-700 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
                      {loadingLista && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
                      Cargar datos
                    </button>
                    <button type="button" onClick={() => { setLista(null); setListaErrores([]); }} disabled={loadingLista} className="rounded px-3 py-1 text-xs hover:bg-neutral-100">
                      Cancelar
                    </button>
                  </span>
                </div>
              )}
              <dl className="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-sm">
                {datos.filas.map((f) => (
                  <div key={f.label} className="grid grid-cols-[9rem_1fr] gap-3 px-3 py-2">
                    <dt className="text-neutral-500">{f.label}</dt>
                    {editing?.paso === f.paso ? (
                      <dd className="space-y-1">
                        <input
                          autoFocus
                          value={editing.value}
                          onChange={(e) => setEditing({ paso: f.paso, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") save();
                            if (e.key === "Escape") {
                              e.stopPropagation();
                              setEditing(null);
                              setEditError(null);
                            }
                          }}
                          aria-label={`Editar ${f.label}`}
                          className="w-full rounded-md border border-neutral-300 px-2 py-1 text-sm"
                        />
                        {editError && (
                          <p role="alert" className="text-xs text-red-700">
                            {editError}
                          </p>
                        )}
                        <span className="flex gap-2">
                          <button type="button" onClick={save} disabled={saving} className="flex items-center gap-1 rounded bg-emerald-700 px-2 py-0.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
                            {saving && <Loader2 className="size-3 animate-spin" aria-hidden="true" />}
                            Guardar
                          </button>
                          <button type="button" onClick={() => { setEditing(null); setEditError(null); }} disabled={saving} className="rounded px-2 py-0.5 text-xs hover:bg-neutral-100">
                            Cancelar
                          </button>
                        </span>
                      </dd>
                    ) : (
                      <dd className="flex items-start justify-between gap-2">
                        <span className={f.value ? "break-words text-neutral-900" : "font-medium text-amber-700"}>{f.value ?? "Falta"}</span>
                        <button
                          type="button"
                          onClick={() => { setEditing({ paso: f.paso, value: f.edit }); setEditError(null); }}
                          aria-label={f.value ? `Editar ${f.label}` : `Completar ${f.label}`}
                          title={f.value ? "Editar" : "Completar"}
                          className="shrink-0 rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </button>
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
              <p className="text-xs text-neutral-500">Incluye datos de salud: tratalos con confidencialidad.</p>
            </>
          )}
          <div className="flex justify-end gap-2">
            {datos && (
              <a
                href={`/admin/ficha-socio/${conversationId}?descargar=1`}
                className="flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
              >
                <FileDown className="size-4" aria-hidden="true" />
                Exportar PDF
              </a>
            )}
            {datos && (
              <button
                type="button"
                onClick={copy}
                className="flex items-center gap-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
              >
                {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                {copied ? "Copiado" : "Copiar datos"}
              </button>
            )}
            <button type="button" onClick={() => close()} className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-800">
              Cerrar
            </button>
          </div>
        </div>
      )}
    </AnimatedModal>
  );
}
