"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { ArrowDown, ArrowUp, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Segmented } from "@/components/admin/ui/segmented";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { GroupPreview } from "@/components/admin/ajustes/copy-previews";
import { saveSiteCopy } from "@/app/admin/ajustes/textos/actions";
import { fillOngRecord } from "@/lib/brand/ong-fill";
import { DEFAULT_COPY, DEFAULT_FAQ, FAQ_LIMITS, GROUPS, type FaqItem, type GroupDef } from "@/lib/site-copy/schema";
import { cn } from "@/lib/utils";

const field =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";
const PILL = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as const;
const AREAS = ["Inicio", "Sitio", "Páginas"] as const;
const AREA_HINT: Record<(typeof AREAS)[number], string> = { Inicio: "Portada del sitio", Sitio: "En todas las páginas", Páginas: "Páginas internas" };

const unbalanced = (s: string) => (s.match(/\*/g) ?? []).length % 2 === 1;
const sameFaq = (a: FaqItem[], b: FaqItem[]) => JSON.stringify(a) === JSON.stringify(b);

export function CopyEditor({ initialValues, initialFaq, brandName }: { initialValues: Record<string, string>; initialFaq: FaqItem[]; brandName?: string }) {
  const router = useRouter();
  const [baseline, setBaseline] = useState({ v: initialValues, faq: initialFaq });
  const [values, setValues] = useState(initialValues);
  const [faq, setFaq] = useState(initialFaq);
  const [groupId, setGroupId] = useState(GROUPS[0].id);
  const [focus, setFocus] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const previewRef = useRef<HTMLDivElement>(null);

  const group = GROUPS.find((g) => g.id === groupId) ?? GROUPS[0];

  const dirtyKeys = useMemo(() => Object.keys(values).filter((k) => values[k] !== baseline.v[k]), [values, baseline.v]);
  const faqDirty = !sameFaq(faq, baseline.faq);
  const dirtyCount = dirtyKeys.length + (faqDirty ? 1 : 0);

  const customized = (g: GroupDef) => g.fields.some((f) => values[f.key] !== f.def) || (g.id === "faq" && !sameFaq(faq, DEFAULT_FAQ));
  const hasError = Object.keys(errors).length > 0 || GROUPS.some((g) => g.fields.some((f) => unbalanced(values[f.key] ?? "")));

  // Lleva la vista previa al texto que se está editando.
  useEffect(() => {
    if (!focus) return;
    previewRef.current?.querySelector(`[data-pv="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focus]);

  function setField(key: string, v: string) {
    setValues((s) => ({ ...s, [key]: v }));
    setErrors((e) => (e[key] ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== key)) : e));
  }

  function save() {
    setServerError(null);
    start(async () => {
      const res = await saveSiteCopy({ fields: values, faq });
      if (res.ok) {
        setBaseline({ v: values, faq });
        setErrors({});
        setSaved(true);
        router.refresh();
        return;
      }
      setErrors(res.fieldErrors ?? {});
      setServerError(res.error === "error_guardar" ? "No pudimos guardar. Probá de nuevo." : res.error === "datos_invalidos" ? "Revisá los campos marcados." : (res.error ?? null));
    });
  }

  function discard() {
    setValues(baseline.v);
    setFaq(baseline.faq);
    setErrors({});
    setServerError(null);
  }

  const moveFaq = (i: number, d: -1 | 1) =>
    setFaq((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-5">
        {/* Selector de sección: pastilla verde deslizante compartida entre las tres áreas */}
        <LayoutGroup id="copy-groups">
          <div className="space-y-2 rounded-xl border border-neutral-200 bg-white p-3">
            {AREAS.map((area) => (
              <div key={area} className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
                <div className="w-32 shrink-0 pt-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{area}</p>
                  <p className="text-[11px] text-neutral-400">{AREA_HINT[area]}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {GROUPS.filter((g) => g.area === area).map((g) => {
                    const active = g.id === groupId;
                    return (
                      <motion.button
                        key={g.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => { setGroupId(g.id); setFocus(null); }}
                        whileTap={{ scale: 0.96 }}
                        className={cn("relative rounded-md px-3 py-1.5 text-sm transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600", active ? "font-medium text-white" : "text-neutral-600 hover:bg-neutral-100")}
                      >
                        {active ? <motion.span layoutId="copy-pill" aria-hidden="true" className="absolute inset-0 rounded-md bg-neutral-900 shadow-sm" transition={PILL} /> : null}
                        <span className="relative flex items-center gap-1.5">
                          {g.title}
                          {customized(g) ? <span aria-label="Personalizado" title="Tiene textos personalizados" className={cn("size-1.5 rounded-full", active ? "bg-lime-300" : "bg-emerald-600")} /> : null}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </LayoutGroup>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          {/* Campos */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={group.id}
              initial={{ opacity: 0, x: 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
              aria-label={group.title}
              className="space-y-4 rounded-xl border border-neutral-200 bg-white p-5"
            >
              <header className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">{group.title}</h2>
                  <p className="text-sm text-neutral-500">{group.description}</p>
                </div>
                {group.fields.some((f) => values[f.key] !== f.def) || (group.id === "faq" && !sameFaq(faq, DEFAULT_FAQ)) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setValues((s) => ({ ...s, ...Object.fromEntries(group.fields.map((f) => [f.key, f.def])) }));
                      if (group.id === "faq") setFaq(DEFAULT_FAQ);
                    }}
                    className="flex shrink-0 items-center gap-1.5 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs hover:bg-neutral-100"
                  >
                    <RotateCcw className="size-3.5" /> Restaurar sección
                  </button>
                ) : null}
              </header>

              <div className="space-y-4">
                {group.fields.map((f, i) => {
                  const val = values[f.key] ?? f.def;
                  const err = errors[f.key] ?? (unbalanced(val) ? "Falta cerrar un asterisco (*)." : undefined);
                  const changed = val !== f.def;
                  const Tag = f.kind === "text" ? "textarea" : "input";
                  return (
                    <div key={f.key} className="tgg-rise space-y-1" style={{ "--d": `${Math.min(i, 8) * 0.035}s` } as React.CSSProperties}>
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor={f.key} className="text-xs font-medium text-neutral-600">{f.label}</label>
                        {changed ? (
                          <button type="button" onClick={() => setField(f.key, f.def)} className="flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-900">
                            <RotateCcw className="size-3" /> Original
                          </button>
                        ) : null}
                      </div>
                      <Tag
                        id={f.key}
                        value={val}
                        rows={f.kind === "text" ? Math.max(2, Math.min(5, Math.ceil(val.length / 55))) : undefined}
                        onChange={(e) => setField(f.key, e.target.value)}
                        onFocus={() => setFocus(f.key)}
                        onBlur={() => setFocus((k) => (k === f.key ? null : k))}
                        maxLength={f.max + 40}
                        aria-invalid={!!err}
                        className={cn(field, f.kind === "text" && "resize-y", err && "border-red-400")}
                      />
                      <div className="flex justify-between gap-2 text-xs">
                        <span className={err ? "text-red-600" : "text-neutral-500"}>{err ?? f.hint ?? ""}</span>
                        <span className={cn("tabular-nums", val.length > f.max ? "font-medium text-red-600" : "text-neutral-400")}>{val.length}/{f.max}</span>
                      </div>
                    </div>
                  );
                })}

                {group.id === "faq" ? (
                  <div className="space-y-3 border-t border-neutral-200 pt-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold">Preguntas y respuestas</h3>
                      <span className="text-xs text-neutral-500">{faq.length}/{FAQ_LIMITS.maxItems}</span>
                    </div>
                    <AnimatePresence initial={false}>
                      {faq.map((it, i) => (
                        <motion.div
                          key={i}
                          layout
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: 24 }}
                          transition={{ duration: 0.22, ease: "easeOut" }}
                          className="space-y-2 rounded-lg border border-neutral-200 bg-neutral-50/60 p-3"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-neutral-500">{String(i + 1).padStart(2, "0")}</span>
                            <input
                              aria-label={`Pregunta ${i + 1}`}
                              value={it.q}
                              maxLength={FAQ_LIMITS.q}
                              placeholder="Pregunta"
                              onChange={(e) => setFaq((l) => l.map((x, k) => (k === i ? { ...x, q: e.target.value } : x)))}
                              className={cn(field, "py-1.5")}
                            />
                            <div className="flex shrink-0 gap-0.5">
                              <button type="button" onClick={() => moveFaq(i, -1)} disabled={i === 0} aria-label="Subir" className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30"><ArrowUp className="size-4" /></button>
                              <button type="button" onClick={() => moveFaq(i, 1)} disabled={i === faq.length - 1} aria-label="Bajar" className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30"><ArrowDown className="size-4" /></button>
                              <button type="button" onClick={() => setFaq((l) => l.filter((_, k) => k !== i))} aria-label="Quitar pregunta" className="rounded-md p-1.5 text-neutral-500 hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></button>
                            </div>
                          </div>
                          <textarea
                            aria-label={`Respuesta ${i + 1}`}
                            value={it.a}
                            maxLength={FAQ_LIMITS.a}
                            rows={3}
                            placeholder="Respuesta"
                            onChange={(e) => setFaq((l) => l.map((x, k) => (k === i ? { ...x, a: e.target.value } : x)))}
                            className={cn(field, "resize-y")}
                          />
                          <div className="flex justify-between text-xs">
                            <span className="text-red-600">{errors[`faq.${i}`] ?? ""}</span>
                            <span className="tabular-nums text-neutral-400">{it.a.length}/{FAQ_LIMITS.a}</span>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                    <button
                      type="button"
                      disabled={faq.length >= FAQ_LIMITS.maxItems}
                      onClick={() => setFaq((l) => [...l, { q: "", a: "" }])}
                      className="flex items-center gap-1.5 rounded-md border border-dashed border-neutral-300 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-100 disabled:opacity-40"
                    >
                      <Plus className="size-4" /> Agregar pregunta
                    </button>
                  </div>
                ) : null}
              </div>
            </motion.section>
          </AnimatePresence>

          {/* Vista previa */}
          <aside aria-label="Vista previa" className="space-y-3 xl:sticky xl:top-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Vista previa</h2>
                <p className="text-xs text-neutral-500">Se actualiza mientras escribís. El texto que editás se marca en verde.</p>
              </div>
              <Segmented
                aria-label="Tamaño de la vista previa"
                value={mobile ? "mobile" : "desktop"}
                onChange={(v) => setMobile(v === "mobile")}
                options={[{ value: "desktop", label: "Escritorio" }, { value: "mobile", label: "Celular" }]}
              />
            </div>
            <div className="rounded-xl border border-neutral-200 bg-neutral-100 p-3">
              <div ref={previewRef} className={cn("mx-auto transition-[max-width] duration-300 ease-out", mobile ? "max-w-[340px]" : "max-w-full")}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={group.id}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <GroupPreview group={group.id} v={fillOngRecord({ ...DEFAULT_COPY, ...values }, { name: brandName ?? "Tu ONG", legalName: null, email: null, phone: null, address: null })} faq={faq} focus={focus} mobile={mobile} brandName={brandName} />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </aside>
        </div>

        {/* Barra de guardado */}
        <AnimatePresence>
          {dirtyCount > 0 || serverError ? (
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 shadow-lg"
              role="region"
              aria-label="Guardar cambios"
            >
              <p className={cn("text-sm", serverError ? "text-red-600" : "text-neutral-600")}>
                {serverError ?? `${dirtyCount} ${dirtyCount === 1 ? "cambio sin guardar" : "cambios sin guardar"}`}
              </p>
              <div className="flex gap-2">
                <button type="button" onClick={discard} disabled={pending} className="h-9 rounded-md border border-neutral-300 px-3 text-sm hover:bg-neutral-100 disabled:opacity-50">Descartar</button>
                <button type="button" onClick={save} disabled={pending || hasError} className="flex h-9 items-center gap-2 rounded-md bg-neutral-900 px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-50">
                  {pending ? <Loader2 className="size-4 animate-spin" /> : null}
                  Guardar cambios
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Textos del sitio guardados!" />
      </div>
    </MotionConfig>
  );
}
