"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { ArrowLeft, ClipboardList, Lock, ScrollText, ShieldCheck } from "lucide-react";

const EASE = [0.22, 1, 0.36, 1] as const;

const PUNTOS = [
  { icon: ClipboardList, t: "Es obligatorio", d: "Sin tu historia clínica no podemos reservar tu día y horario." },
  { icon: Lock, t: "Secreto profesional", d: "Solo la ve tu médica. No se comparte con terceros." },
  { icon: ScrollText, t: "Declaración jurada", d: "Completala con sinceridad: forma parte de tu consulta médica." },
];

/** Aviso previo a la historia clínica: explica qué se pide y por qué, y pide aceptación expresa antes de mostrar el formulario. */
export function IntakeIntro({
  doctorName,
  busy,
  onAccept,
  onBack,
  stagger,
  slideIn,
  btnCls,
}: {
  doctorName?: string;
  /** El panel se está agrandando: los botones quedan quietos hasta que aparece el formulario. */
  busy: boolean;
  onAccept: () => void;
  onBack?: () => void;
  stagger: Variants;
  slideIn: Variants;
  btnCls: string;
}) {
  const reduce = useReducedMotion();
  const [declined, setDeclined] = useState(false);
  return (
    <motion.section aria-labelledby="gate-intake" variants={stagger} initial="hidden" animate="show" className="space-y-5 text-left">
      {onBack && (
        <button type="button" onClick={onBack} disabled={busy} className="inline-flex items-center gap-2 text-sm font-bold text-pub-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:opacity-50">
          <ArrowLeft className="size-4" aria-hidden="true" /> Volver al pago
        </button>
      )}
      <div className="space-y-2">
        <motion.p variants={slideIn} className="inline-flex items-center gap-2 rounded-full bg-pub-lime/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-pub-lime">
          <ShieldCheck className="size-4" aria-hidden="true" /> Pago recibido · Siguiente paso
        </motion.p>
        <motion.h2 variants={slideIn} id="gate-intake" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          Necesitamos tu historia clínica
        </motion.h2>
        <motion.p variants={slideIn} className="leading-relaxed text-pub-on-night-dim">
          Antes de elegir tu día y horario, {doctorName ? `${doctorName} necesita` : "necesitamos"} que completes un formulario personal con tus datos y
          tu salud. Así la consulta es más ágil y segura. Lo vas a completar en pantalla completa, paso a paso.
        </motion.p>
      </div>

      <ul className="space-y-3">
        {PUNTOS.map(({ icon: Icon, t, d }) => (
          <motion.li key={t} variants={slideIn} className="flex items-start gap-3 rounded-xl border border-pub-line-dark bg-pub-night-2 p-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-pub-lime/15 text-pub-lime">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 text-sm">
              <span className="block font-bold text-pub-on-night">{t}</span>
              <span className="block text-pub-on-night-dim">{d}</span>
            </span>
          </motion.li>
        ))}
      </ul>

      <motion.p variants={slideIn} className="text-sm leading-relaxed text-pub-on-night-dim">
        Al aceptar, autorizás el tratamiento de tus datos personales y de salud para tu atención médica (Ley 25.326).
      </motion.p>

      <motion.div variants={slideIn} className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={onAccept} className={`${btnCls} bg-pub-lime text-pub-night hover:brightness-110 disabled:opacity-60`}>
          Acepto
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setDeclined(true)}
          className={`${btnCls} border-2 border-pub-on-night/40 text-pub-on-night hover:border-pub-lime hover:bg-pub-lime/15 hover:text-pub-lime disabled:opacity-60`}
        >
          No acepto
        </button>
      </motion.div>

      <AnimatePresence>
        {declined && !busy && (
          <motion.div
            role="alert"
            initial={{ opacity: 0, x: reduce ? 0 : 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ duration: reduce ? 0.12 : 0.5, ease: EASE }}
            className="space-y-3 rounded-xl border border-red-300/40 bg-red-400/10 p-4 text-sm text-red-200"
          >
            <p>
              Entendido. Sin tu historia clínica no podemos reservar la consulta, porque la médica la necesita para atenderte. Podés cerrar esta ventana y
              volver cuando quieras.
            </p>
            <button type="button" onClick={() => setDeclined(false)} className="font-bold text-pub-on-night underline underline-offset-2 hover:text-pub-lime">
              Cambié de idea
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
