"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Lock, Pencil, ShieldAlert } from "lucide-react";
import { buildArPhone, digitsOnly } from "@/lib/phone/ar-phone";
import { cleanValue, SECTIONS, validateSection, type Field, type IntakeValues } from "@/lib/turnos/intake";

const EASE = [0.22, 1, 0.36, 1] as const;
const inputBase =
  "min-h-12 rounded-lg border-2 border-pub-on-night/25 bg-pub-night px-4 text-base text-pub-on-night placeholder:text-pub-on-night-dim/60 outline-none transition-colors duration-200 focus:border-pub-lime aria-[invalid=true]:border-red-400 [color-scheme:dark]";
const inputCls = `${inputBase} w-full`;

/** WhatsApp en tres partes (prefijo fijo, área, número): emite el valor final «+549…». */
function PhoneInputs({ id, invalid, describedBy, onValue }: { id: string; invalid: boolean; describedBy: string; onValue: (v: string) => void }) {
  const [area, setArea] = useState("");
  const [num, setNum] = useState("");
  const update = (a: string, n: string) => {
    setArea(a);
    setNum(n);
    onValue(buildArPhone(a, n) || (a || n ? `+549${digitsOnly(a)}${n}` : ""));
  };
  return (
    <div className="flex w-full min-w-0 items-stretch gap-2" role="group" aria-label="WhatsApp">
      <span className={`${inputBase} flex shrink-0 select-none items-center px-3 text-pub-on-night-dim`}>+54 9</span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-area-code"
        maxLength={4}
        placeholder="Área"
        aria-label="Código de área, sin 0"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={area}
        onChange={(e) => update(digitsOnly(e.target.value).replace(/^0+/, "").slice(0, 4), num)}
        className={`${inputBase} w-20 shrink-0 px-3`}
      />
      <input
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        maxLength={8}
        placeholder="Número, sin 15"
        aria-label="Número, sin 15"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={num}
        onChange={(e) => update(area, digitsOnly(e.target.value).slice(0, 8))}
        className={`${inputBase} min-w-0 flex-1 px-3`}
      />
    </div>
  );
}

/** Fecha en tres casillas (día / mes / año) con avance automático: sin calendario nativo, igual que el resto del formulario. */
function DateInputs({ id, value, invalid, describedBy, onChange }: { id: string; value: string; invalid: boolean; describedBy: string; onChange: (v: string) => void }) {
  const [y0, m0, d0] = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-") : ["", "", ""];
  const [d, setD] = useState(d0);
  const [m, setM] = useState(m0);
  const [y, setY] = useState(y0);
  const mRef = useRef<HTMLInputElement>(null);
  const yRef = useRef<HTMLInputElement>(null);
  const emit = (dd: string, mm: string, yy: string) => onChange(dd || mm || yy ? `${yy.padStart(4, "0")}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}` : "");
  const box = `${inputBase} px-3 text-center`;
  const common = { inputMode: "numeric" as const, autoComplete: "off", "aria-invalid": invalid || undefined, "aria-describedby": describedBy };
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Fecha de nacimiento">
      <input id={id} {...common} aria-label="Día" placeholder="DD" maxLength={2} value={d} className={`${box} w-16`}
        onChange={(e) => { const v = digitsOnly(e.target.value).slice(0, 2); setD(v); emit(v, m, y); if (v.length === 2) mRef.current?.focus(); }} />
      <span className="text-pub-on-night-dim" aria-hidden="true">/</span>
      <input ref={mRef} {...common} aria-label="Mes" placeholder="MM" maxLength={2} value={m} className={`${box} w-16`}
        onChange={(e) => { const v = digitsOnly(e.target.value).slice(0, 2); setM(v); emit(d, v, y); if (v.length === 2) yRef.current?.focus(); }} />
      <span className="text-pub-on-night-dim" aria-hidden="true">/</span>
      <input ref={yRef} {...common} aria-label="Año" placeholder="AAAA" maxLength={4} value={y} className={`${box} w-24`}
        onChange={(e) => { const v = digitsOnly(e.target.value).slice(0, 4); setY(v); emit(d, m, v); }} />
    </div>
  );
}

function FieldInput({ f, value, error, onChange, item }: { f: Field; value: string; error?: string; onChange: (v: string) => void; item: Variants }) {
  const id = `ik-${f.id}`;
  const descr = `${id}-help ${id}-err`;
  const common = { id, "aria-invalid": error ? true : undefined, "aria-describedby": descr, className: inputCls } as const;
  let control: React.ReactNode;
  if (f.kind === "phone") {
    control = <PhoneInputs id={id} invalid={!!error} describedBy={descr} onValue={onChange} />;
  } else if (f.kind === "radio") {
    const opts = f.options ?? [];
    const isOther = !!value && !opts.includes(value);
    control = (
      <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={descr} className="space-y-2">
        {opts.map((o) => {
          const on = value === o;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o)}
              className={`flex min-h-12 w-full items-center gap-3 rounded-lg border-2 px-4 text-left text-base transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime ${
                on ? "border-pub-lime bg-pub-lime/10 text-pub-on-night" : "border-pub-on-night/25 text-pub-on-night hover:border-pub-lime/60"
              }`}
            >
              <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-on-night/40"}`}>
                {on && <Check className="size-3" aria-hidden="true" />}
              </span>
              {o}
            </button>
          );
        })}
        {f.other && (
          <div className={`flex min-h-12 items-center gap-3 rounded-lg border-2 px-4 transition-colors duration-200 ${isOther ? "border-pub-lime bg-pub-lime/10" : "border-pub-on-night/25"}`}>
            <span className={`grid size-5 shrink-0 place-items-center rounded-full border-2 ${isOther ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-on-night/40"}`}>
              {isOther && <Check className="size-3" aria-hidden="true" />}
            </span>
            <input
              type="text"
              aria-label="Otro"
              placeholder="Otro: escribilo acá"
              maxLength={f.max}
              value={isOther ? value : ""}
              onChange={(e) => onChange(e.target.value)}
              className="min-h-11 w-full bg-transparent text-base text-pub-on-night outline-none placeholder:text-pub-on-night-dim/60"
            />
          </div>
        )}
      </div>
    );
  } else if (f.kind === "number") {
    control = (
      <div className="flex items-center gap-3">
        <input {...common} type="text" inputMode="decimal" placeholder={f.placeholder} maxLength={6} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))} className={`${inputCls} max-w-40`} />
        {f.unit && <span className="text-base font-bold text-pub-on-night-dim">{f.unit}</span>}
      </div>
    );
  } else if (f.kind === "date") {
    control = <DateInputs id={id} value={value} invalid={!!error} describedBy={descr} onChange={onChange} />;
  } else if (f.kind === "tel") {
    control = <input {...common} type="tel" inputMode="numeric" maxLength={15} placeholder="Ej.: 1155551234" value={value} onChange={(e) => onChange(digitsOnly(e.target.value).slice(0, 15))} className={`${inputCls} max-w-72`} />;
  } else if (f.kind === "dni") {
    control = <input {...common} type="text" inputMode="numeric" autoComplete="off" maxLength={10} value={value} onChange={(e) => onChange(digitsOnly(e.target.value).slice(0, 8))} className={`${inputCls} max-w-56`} />;
  } else {
    control = (
      <input
        {...common}
        type={f.kind === "email" ? "email" : "text"}
        inputMode={f.kind === "email" ? "email" : undefined}
        autoComplete={f.autoComplete}
        maxLength={f.max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <motion.div variants={item} className="space-y-1.5">
      <label htmlFor={f.kind === "radio" ? undefined : id} id={`${id}-label`} className="block text-sm font-bold text-pub-on-night">
        {f.label}
        {f.required ? <span aria-hidden="true" className="text-pub-lime"> *</span> : <span className="font-normal text-pub-on-night-dim"> (opcional)</span>}
      </label>
      {f.help && (
        <p id={`${id}-help`} className="text-sm text-pub-on-night-dim">
          {f.help}
        </p>
      )}
      {control}
      <p id={`${id}-err`} role={error ? "alert" : undefined} className={`text-sm text-red-300 ${error ? "" : "hidden"}`}>
        {error}
      </p>
    </motion.div>
  );
}

/** Historia clínica interna: una sección por pantalla, con slide-in, validación clara y un repaso final antes de confirmar. */
export function IntakeStep({
  initial,
  onBack,
  onComplete,
  btnCls,
  sidebar = false,
}: {
  initial: IntakeValues | null;
  onBack?: () => void;
  onComplete: (values: IntakeValues) => void;
  stagger?: Variants;
  slideIn?: Variants;
  btnCls: string;
  /** Pantalla completa: muestra la lista de secciones a la izquierda (solo pantallas anchas). */
  sidebar?: boolean;
}) {
  const reduce = useReducedMotion();
  const [values, setValues] = useState<IntakeValues>(initial ?? {});
  const [idx, setIdx] = useState(0); // 0..n-1 secciones, n = repaso
  const [dir, setDir] = useState<1 | -1>(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sworn, setSworn] = useState(false);
  const [needSworn, setNeedSworn] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const n = SECTIONS.length;
  const review = idx === n;
  const shift = reduce ? 0 : 36;

  const list: Variants = { hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.08, delayChildren: 0.1 } } };
  const item: Variants = { hidden: { opacity: 0, x: reduce ? 0 : 32 }, show: { opacity: 1, x: 0, transition: { duration: reduce ? 0.12 : 0.55, ease: EASE } } };

  const go = (to: number) => {
    setDir(to >= idx ? 1 : -1);
    setIdx(to);
    setErrors({});
    requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: false }));
  };
  const set = (id: string, v: string) => {
    setValues((p) => ({ ...p, [id]: v }));
    if (errors[id]) setErrors((p) => ({ ...p, [id]: "" }));
  };

  function next() {
    const s = SECTIONS[idx];
    const errs = validateSection(s, values);
    if (Object.keys(errs).length) {
      setErrors(errs);
      const first = s.fields.find((f) => errs[f.id]);
      if (first) requestAnimationFrame(() => document.getElementById(`ik-${first.id}`)?.focus());
      return;
    }
    go(idx + 1);
  }

  function confirm() {
    if (!sworn) return setNeedSworn(true);
    const clean: IntakeValues = {};
    for (const s of SECTIONS) for (const f of s.fields) clean[f.id] = cleanValue(f, values[f.id]);
    onComplete(clean);
  }

  const total = n + 1;
  const names = [...SECTIONS.map((s) => s.title), "Revisión"];
  return (
    <div className={sidebar ? "lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12" : undefined}>
    {sidebar && (
      <nav aria-label="Secciones de tu historia clínica" className="hidden lg:block">
        <ol className="sticky top-2 space-y-1">
          {names.map((t, i) => {
            const done = i < idx;
            const cur = i === idx;
            return (
              <li key={t}>
                <button
                  type="button"
                  disabled={!done}
                  onClick={() => go(i)}
                  aria-current={cur ? "step" : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime ${
                    cur ? "bg-pub-lime/15 text-pub-lime" : done ? "text-pub-on-night hover:bg-pub-on-night/5" : "text-pub-on-night-dim"
                  } disabled:cursor-default`}
                >
                  <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${cur ? "bg-pub-lime text-pub-night" : done ? "bg-pub-lime/30 text-pub-on-night" : "bg-pub-on-night/10"}`}>
                    {done ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
                  </span>
                  {t}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    )}
    <section aria-labelledby="ik-title" className="min-w-0 max-w-full space-y-5 overflow-x-hidden text-left">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          {idx === 0 ? (
            onBack ? (
              <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-bold text-pub-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                <ArrowLeft className="size-4" aria-hidden="true" /> Volver
              </button>
            ) : (
              <span />
            )
          ) : (
            <button type="button" onClick={() => go(idx - 1)} className="inline-flex items-center gap-2 text-sm font-bold text-pub-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
              <ArrowLeft className="size-4" aria-hidden="true" /> Atrás
            </button>
          )}
          <p className="text-sm font-semibold text-pub-lime">
            {review ? "Último paso" : `Paso ${idx + 1} de ${total}`}
          </p>
        </div>
        <div role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={idx + 1} aria-label="Progreso de tu historia clínica" className="h-2 overflow-hidden rounded-full bg-pub-on-night/10">
          <div className="h-full rounded-full bg-pub-lime transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${((idx + 1) / total) * 100}%` }} />
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={idx}
          initial={{ opacity: 0, x: dir * shift }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -dir * shift }}
          transition={{ duration: reduce ? 0.12 : 0.35, ease: EASE }}
          className="space-y-5"
        >
          {!review ? (
            <>
              <div className="space-y-1">
                {idx === 0 && (
                  <p className="mb-2 flex items-start gap-2 rounded-xl border border-pub-line-dark p-3 text-sm leading-relaxed text-pub-on-night-dim">
                    <Lock className="mt-0.5 size-4 shrink-0 text-pub-lime" aria-hidden="true" />
                    <span>
                      Esta ficha forma parte de tu consulta médica: queda bajo <strong className="text-pub-on-night">secreto profesional</strong> y solo la ve tu médica.
                      Tiene carácter de declaración jurada, así que completala con sinceridad.
                    </span>
                  </p>
                )}
                <h2 id="ik-title" ref={titleRef} tabIndex={-1} className="font-pub-serif text-2xl font-semibold text-pub-on-night outline-none sm:text-3xl">
                  {SECTIONS[idx].title}
                </h2>
                <p className="leading-relaxed text-pub-on-night-dim">{SECTIONS[idx].intro}</p>
              </div>
              <motion.div variants={list} initial="hidden" animate="show" className="space-y-5">
                {SECTIONS[idx].fields.map((f) => (
                  <FieldInput key={f.id} f={f} value={values[f.id] ?? ""} error={errors[f.id] || undefined} onChange={(v) => set(f.id, v)} item={item} />
                ))}
              </motion.div>
              <button type="button" onClick={next} className={`${btnCls} w-full bg-pub-lime text-pub-night hover:brightness-110 sm:w-auto`}>
                Siguiente
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <h2 id="ik-title" ref={titleRef} tabIndex={-1} className="font-pub-serif text-2xl font-semibold text-pub-on-night outline-none sm:text-3xl">
                  Revisá tus datos
                </h2>
                <p className="leading-relaxed text-pub-on-night-dim">Confirmá que todo esté correcto. Si algo no está bien, tocá «Editar».</p>
              </div>
              <motion.div variants={list} initial="hidden" animate="show" className="space-y-3">
                {SECTIONS.map((s, i) => (
                  <motion.div key={s.id} variants={item} className="rounded-xl border border-pub-line-dark bg-pub-night-2 p-4">
                    <div className="mb-1 flex items-center justify-between gap-3">
                      <p className="text-sm font-bold text-pub-lime">{s.title}</p>
                      <button type="button" onClick={() => go(i)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-pub-on-night/30 px-3 text-sm font-bold text-pub-on-night transition-colors hover:border-pub-lime hover:bg-pub-lime/15 hover:text-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                        <Pencil className="size-3.5" aria-hidden="true" /> Editar
                      </button>
                    </div>
                    <dl>
                      {s.fields.map((f) => {
                        const v = values[f.id];
                        if (!v) return null;
                        return (
                          <div key={f.id} className="border-t border-pub-line-dark py-1.5 first:border-t-0">
                            <dt className="text-xs text-pub-on-night-dim">{f.label}</dt>
                            <dd className="text-sm font-bold text-pub-on-night">{f.kind === "phone" ? v.replace("+549", "+54 9 ") : f.unit ? `${v} ${f.unit}` : v}</dd>
                          </div>
                        );
                      })}
                    </dl>
                  </motion.div>
                ))}
              </motion.div>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-pub-lime/40 bg-pub-lime/10 p-3 text-sm font-bold text-pub-on-night">
                <input type="checkbox" checked={sworn} onChange={(e) => { setSworn(e.target.checked); setNeedSworn(false); }} className="mt-0.5 size-5 shrink-0 accent-pub-lime" />
                Declaro que los datos que completé son verdaderos.
              </label>
              <AnimatePresence>
                {needSworn && !sworn && (
                  <motion.div
                    role="alert"
                    initial={{ opacity: 0, x: reduce ? 0 : 28 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.2 } }}
                    transition={{ duration: reduce ? 0.12 : 0.5, ease: EASE }}
                    className="flex items-start gap-3 rounded-xl border border-red-300/40 bg-red-400/10 p-3 text-sm text-red-200"
                  >
                    <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                    <span>Marcá la declaración para confirmar tu historia clínica y avanzar a la reserva del turno.</span>
                  </motion.div>
                )}
              </AnimatePresence>
              <button type="button" onClick={confirm} className={`${btnCls} w-full bg-pub-lime text-pub-night hover:brightness-110 sm:w-auto`}>
                Confirmar y continuar
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
              </button>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
    </div>
  );
}
