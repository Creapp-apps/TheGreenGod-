"use client";

import { tooManyMessage } from "@/lib/publico/wait";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion, type Variants } from "motion/react";
import { ArrowRight, CircleCheck, Clock } from "lucide-react";
import { submitLinkCodeLater } from "@/app/(public)/actions";
import type { Step } from "@/lib/publico/guias";
import type { BookingTicket } from "@/lib/turnos/booking-ticket";
import { BOOKING_SUCCESS } from "@/lib/publico/booking-messages";
import { CodeStep } from "./code-step";
import { LinkCodeWizard } from "./link-code-wizard";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Después de reservar: confirma la reserva y ofrece empezar ya el trámite en el REPROCANN (guía + código), o dejarlo para después. */
export function PostBooking({
  ticket,
  steps,
  onDone,
  stagger,
  slideIn,
  btnCls,
}: {
  ticket?: BookingTicket;
  steps: Step[];
  onDone?: () => void;
  stagger: Variants;
  slideIn: Variants;
  btnCls: string;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [view, setView] = useState<"resumen" | "guia" | "codigo" | "fin">("resumen");
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const finish = () => (onDone ? onDone() : router.push("/"));

  async function saveCode(code: string) {
    setError(null);
    if (!ticket) return setView("fin");
    setSaving(true);
    try {
      const r = await submitLinkCodeLater({ ticket, code });
      if (r.ok) {
        setSaved(true);
        setView("fin");
      } else setError(r.error === "demasiados_intentos" ? tooManyMessage("Hiciste muchos intentos seguidos.", r.retryAfter) : r.error === "codigo_invalido" ? "Revisá tu código de vinculación: debe tener 13 letras y números." : "No pudimos guardar el código. Probá de nuevo.");
    } catch {
      setError("No pudimos guardar el código. Probá de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  if (view === "guia")
    return (
      <LinkCodeWizard
        steps={steps}
        step={step}
        done={done}
        onStep={setStep}
        onComplete={(n) => {
          if (n >= steps.length - 1) setView("codigo");
          else {
            setDone((d) => [...new Set([...d, n])]);
            setStep(n + 1);
          }
        }}
      />
    );
  if (view === "codigo") return <CodeStep onBack={() => setView("guia")} onOk={(c) => void saveCode(c)} busy={saving} error={error} />;

  const fin = view === "fin";
  return (
    <motion.section aria-labelledby="pb-title" variants={stagger} initial="hidden" animate="show" className="space-y-5 text-left">
      <motion.div variants={slideIn} className="flex items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-pub-lime text-pub-night">
          <CircleCheck className="size-6" aria-hidden="true" />
        </span>
        <h2 id="pb-title" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          {saved ? "¡Código guardado!" : "¡Reserva recibida!"}
        </h2>
      </motion.div>
      <motion.p variants={slideIn} className="leading-relaxed text-pub-on-night-dim">
        {saved ? "Listo: tu consulta y tu código quedaron registrados. Te vamos a contactar para confirmar y coordinar el pago." : BOOKING_SUCCESS}
      </motion.p>
      <motion.p variants={slideIn} className="flex items-start gap-3 rounded-xl border border-pub-line-dark bg-pub-night-2 p-3 text-sm text-pub-on-night-dim">
        <Clock className="mt-0.5 size-4 shrink-0 text-pub-lime" aria-hidden="true" />
        Tu turno figura como pendiente: todavía no está confirmado. Lo confirma la médica al verificar tu pago.
      </motion.p>

      {!fin && (
        <motion.div
          variants={slideIn}
          className="space-y-3 rounded-2xl border border-pub-lime/40 bg-pub-lime/10 p-4"
        >
          <h3 className="font-pub-serif text-xl font-semibold text-pub-on-night">Mientras tanto, empezá tu trámite en el REPROCANN</h3>
          <p className="text-sm leading-relaxed text-pub-on-night-dim">
            Para tu consulta necesitás tu registro en el REPROCANN y su código de vinculación. Te guiamos paso a paso, desde tu casa. Si te trabás en algún
            punto, nuestro equipo te acompaña.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => setView("guia")} className={`${btnCls} bg-pub-lime text-pub-night hover:brightness-110`}>
              Empezar mi trámite ahora
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setView("codigo")} className={`${btnCls} border-2 border-pub-on-night/40 text-pub-on-night hover:border-pub-lime hover:bg-pub-lime/15 hover:text-pub-lime`}>
              Ya tengo mi código
            </button>
          </div>
        </motion.div>
      )}

      <motion.div variants={slideIn} initial={false} animate={{ opacity: 1 }} transition={{ duration: reduce ? 0.12 : 0.4, ease: EASE }} className="flex flex-wrap items-center gap-4">
        <button type="button" onClick={finish} className={`${btnCls} ${fin ? "bg-pub-lime text-pub-night hover:brightness-110" : "border-2 border-pub-on-night/30 text-pub-on-night hover:bg-pub-on-night/10"}`}>
          {fin ? "Terminar" : "Lo hago más tarde"}
        </button>
        {!fin && <p className="text-sm text-pub-on-night-dim">Podés encontrar la guía cuando quieras en la sección Guías.</p>}
      </motion.div>
    </motion.section>
  );
}
