"use client";

import { useState, useTransition } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, FileText, ListChecks, Loader2, Plus, Trash2, X } from "lucide-react";
import { saveTemplate, setTemplateActive, type ClinicalTemplate } from "@/app/admin/clinica/actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { Select } from "@/components/admin/ui/select";
import { BODY_VARS, FIELD_TYPE_LABEL, FIELD_TYPES, type FieldType, type TemplateField } from "@/lib/clinica/logic";
import { cn } from "@/lib/utils";
import { clinicaError, ghostBtn, inputCls, labelCls, primaryBtn } from "./messages";

const slug = (s: string) => s.normalize("NFKD").replace(/[^\w ]+/g, "").trim().toLowerCase().replace(/\s+/g, "_").slice(0, 30) || "campo";

type Row = { uid: string; id: string; label: string; type: FieldType; required: boolean; options: string; fresh?: boolean };
const SPRING = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as const;

function toRows(fields: TemplateField[]): Row[] {
  return fields.map((f) => ({ uid: crypto.randomUUID(), id: f.id, label: f.label, type: f.type, required: f.required, options: (f.options ?? []).join(", ") }));
}

function TemplateDialog({ template, onClose }: { template: ClinicalTemplate | null; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ClinicalTemplate["kind"]>(template?.kind ?? "evolucion");
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [body, setBody] = useState(template?.body ?? "");
  const [rows, setRows] = useState<Row[]>(toRows(template?.fields ?? []));

  const upd = (i: number, patch: Partial<Row>) => setRows((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((p) => {
      const j = i + d;
      if (j < 0 || j >= p.length) return p;
      const n = [...p];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  function submit(close: (after?: unknown) => void) {
    setError(null);
    const used = new Set<string>();
    const fields = rows
      .filter((r) => r.label.trim())
      .map((r) => {
        let id = r.id || slug(r.label);
        while (used.has(id)) id = `${id}_2`;
        used.add(id);
        return { id, label: r.label.trim(), type: r.type, required: r.required, options: r.type === "select" ? r.options.split(",").map((o) => o.trim()).filter(Boolean) : undefined };
      });
    start(async () => {
      const res = await saveTemplate(template?.id ?? null, { kind, name, description, fields, body });
      if (!res.ok) return setError(clinicaError(res.error));
      close(() => router.refresh());
    });
  }

  return (
    <AnimatedModal onClose={onClose} label="Plantilla" maxWidth="max-w-2xl" busy={pending}>
      {(close) => (
        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit(close);
          }}
        >
          <div className="flex items-start justify-between">
            <h2 className="text-lg font-semibold">{template ? "Editar plantilla" : "Nueva plantilla"}</h2>
            <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <div>
              <span className={labelCls}>Tipo</span>
              <Select
                aria-label="Tipo de plantilla"
                value={kind}
                disabled={!!template}
                onChange={(v) => setKind(v as ClinicalTemplate["kind"])}
                options={[
                  { value: "evolucion", label: "Formulario de evolución" },
                  { value: "documento", label: "Modelo de documento" },
                ]}
              />
            </div>
            <label className="block">
              <span className={labelCls}>Nombre</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required maxLength={120} />
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Descripción (opcional)</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} maxLength={400} />
          </label>

          {kind === "documento" ? (
            <label className="block">
              <span className={labelCls}>Texto del modelo</span>
              <textarea rows={10} value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} required />
              <span className="mt-1 block text-xs text-neutral-500">Podés usar: {BODY_VARS.map((v) => `{{${v}}}`).join(", ")}. Se completan al emitir.</span>
            </label>
          ) : (
            <MotionConfig reducedMotion="user">
              <LayoutGroup>
                <motion.div layout transition={SPRING} className="space-y-2">
                  <span className={labelCls}>Campos</span>
                  <AnimatePresence initial={false}>
                    {rows.length === 0 && (
                      <motion.p key="vacio" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} className="text-sm italic text-neutral-500">
                        Sin campos todavía.
                      </motion.p>
                    )}
                    {rows.map((r, i) => (
                      <motion.div
                        key={r.uid}
                        layout
                        initial={{ opacity: 0, x: 56, height: 0 }}
                        animate={{ opacity: 1, x: 0, height: "auto" }}
                        exit={{ opacity: 0, x: 56, height: 0 }}
                        transition={{ layout: SPRING, default: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } }}
                        className="overflow-hidden"
                      >
                        <div className="space-y-2 rounded-xl border border-neutral-200 bg-white p-3">
                          <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
                            <input value={r.label} onChange={(e) => upd(i, { label: e.target.value })} placeholder="Etiqueta del campo" className={inputCls} maxLength={120} autoFocus={r.fresh} />
                            <Select aria-label="Tipo de campo" size="sm" value={r.type} onChange={(v) => upd(i, { type: v as FieldType })} options={FIELD_TYPES.map((t) => ({ value: t, label: FIELD_TYPE_LABEL[t] }))} />
                          </div>
                          {r.type === "select" && <input value={r.options} onChange={(e) => upd(i, { options: e.target.value })} placeholder="Opciones separadas por coma" className={inputCls} />}
                          <div className="flex items-center justify-between">
                            <Checkbox label="Obligatorio" checked={r.required} onChange={(e) => upd(i, { required: e.target.checked })} />
                            <div className="flex gap-1">
                              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir" className="rounded-md p-1.5 transition-colors hover:bg-neutral-100 disabled:opacity-30">
                                <ArrowUp className="size-4" />
                              </button>
                              <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Bajar" className="rounded-md p-1.5 transition-colors hover:bg-neutral-100 disabled:opacity-30">
                                <ArrowDown className="size-4" />
                              </button>
                              <button type="button" onClick={() => setRows((p) => p.filter((_, j) => j !== i))} aria-label="Quitar campo" className="rounded-md p-1.5 text-red-700 transition-colors hover:bg-red-50">
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  <motion.div layout transition={SPRING}>
                    <button
                      type="button"
                      onClick={() => setRows((p) => [...p.map((r) => ({ ...r, fresh: false })), { uid: crypto.randomUUID(), id: "", label: "", type: "text", required: false, options: "", fresh: true }])}
                      className={ghostBtn}
                    >
                      <Plus className="size-4" aria-hidden="true" /> Agregar campo
                    </button>
                  </motion.div>
                </motion.div>
              </LayoutGroup>
            </MotionConfig>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} disabled={pending} className={ghostBtn}>
              Cancelar
            </button>
            <button type="submit" disabled={pending} className={primaryBtn}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Guardar plantilla
            </button>
          </div>
        </form>
      )}
    </AnimatedModal>
  );
}

export function TemplatesManager({ templates }: { templates: ClinicalTemplate[] }) {
  const router = useRouter();
  const [dlg, setDlg] = useState<{ t: ClinicalTemplate | null } | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Plantillas</h1>
          <p className="text-sm text-neutral-500">Formularios para tus evoluciones y modelos para recetas, certificados e indicaciones.</p>
        </div>
        <button type="button" onClick={() => setDlg({ t: null })} className={primaryBtn}>
          <Plus className="size-4" aria-hidden="true" /> Nueva plantilla
        </button>
      </div>
      {templates.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">Todavía no creaste plantillas.</p>
      ) : (
        <ul className="space-y-3">
          {templates.map((t) => (
            <li key={t.id} className={cn("flex flex-wrap items-center gap-4 rounded-2xl border border-neutral-200/70 bg-white px-4 py-3.5 shadow-sm", !t.active && "opacity-60")}>
              <span className="grid size-10 place-items-center rounded-xl bg-neutral-100 text-neutral-600">{t.kind === "evolucion" ? <ListChecks className="size-5" /> : <FileText className="size-5" />}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{t.name}</p>
                <p className="text-sm text-neutral-500">
                  {t.kind === "evolucion" ? `Formulario · ${t.fields.length} campos` : "Modelo de documento"}
                  {t.description && ` · ${t.description}`}
                </p>
              </div>
              <button type="button" onClick={() => setDlg({ t })} className={ghostBtn}>
                Editar
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => start(async () => { await setTemplateActive(t.id, !t.active); router.refresh(); })}
                className={ghostBtn}
              >
                {t.active ? "Desactivar" : "Activar"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {dlg && <TemplateDialog key={dlg.t?.id ?? "new"} template={dlg.t} onClose={() => setDlg(null)} />}
    </div>
  );
}
