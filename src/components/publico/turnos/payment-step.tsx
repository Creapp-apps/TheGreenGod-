"use client";

import { tooManyMessage } from "@/lib/publico/wait";
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { ArrowLeft, ArrowRight, Check, Copy, ShieldAlert, ShieldCheck } from "lucide-react";
import type { DoctorPayment } from "@/app/(public)/actions";
import { fmtCuit } from "@/lib/clinica/payment-info";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { PROOF_ACCEPT, PROOF_MAX_BYTES, PROOF_PICK_MAX_BYTES, type PaymentProof } from "@/lib/turnos/payment-proof";
import { uploadPaymentProof } from "@/app/(public)/actions";
import { DoctorAvatar, DoctorProfileCard } from "./doctor-profile-view";

function CopyRow({ label, value, shown }: { label: string; value: string; shown?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-pub-line-dark py-2 first:border-t-0">
      <div className="min-w-0">
        <p className="text-xs text-pub-on-night-dim">{label}</p>
        <p className="break-all text-sm font-bold text-pub-on-night">{shown ?? value}</p>
      </div>
      <button
        type="button"
        aria-label={`Copiar ${label}`}
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setDone(true);
            window.setTimeout(() => setDone(false), 1800);
          });
        }}
        className="grid size-9 shrink-0 place-items-center rounded-lg border border-pub-line-dark text-pub-lime transition hover:bg-pub-lime/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
      >
        {done ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

type DoctorLite = { id: string; full_name: string; avatar_url: string | null; especialidad: string | null; matricula: string | null };

/** Paso 1: elegir profesional. Al elegir se despliega su información profesional; avanzar es una decisión del paciente. */
export function ProfessionalStep({
  payments,
  doctors,
  chosen,
  onChoose,
  onAdvance,
  stagger,
  slideIn,
  btnCls,
}: {
  payments: DoctorPayment[];
  doctors: DoctorLite[];
  chosen: string | null;
  onChoose: (id: string) => void;
  onAdvance: () => void;
  stagger: Variants;
  slideIn: Variants;
  btnCls: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.section aria-labelledby="gate-p" variants={stagger} initial="hidden" animate="show" className="space-y-5 text-left">
      <div className="space-y-2">
        <motion.h2 variants={slideIn} id="gate-p" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          {payments.length > 1 ? "¿Con qué profesional querés atenderte?" : "Tu profesional"}
        </motion.h2>
        <motion.p variants={slideIn} className="leading-relaxed text-pub-on-night-dim">
          {payments.length > 1 ? "Elegí con quién querés atenderte y conocé su formación antes de avanzar." : "Conocé su formación y sus registros antes de avanzar."}
        </motion.p>
      </div>
      <div role="radiogroup" aria-label="Profesional" className="space-y-3">
        {payments.map((d) => {
          const on = d.doctorId === chosen;
          const info = doctors.find((x) => x.id === d.doctorId);
          const sub = [info?.especialidad, info?.matricula && `Mat. ${info.matricula}`].filter(Boolean).join(" · ");
          return (
            <motion.button
              key={d.doctorId}
              variants={slideIn}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChoose(d.doctorId)}
              className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime ${
                on ? "border-pub-lime bg-pub-lime/10" : "border-pub-line-dark bg-pub-night-2 hover:border-pub-lime/60"
              }`}
            >
              <span className="relative shrink-0">
                <DoctorAvatar url={info?.avatar_url ?? null} name={d.doctorName} className="size-14 text-lg" />
                {on && (
                  <span className="absolute -bottom-0.5 -right-0.5 grid size-5 place-items-center rounded-full bg-pub-lime text-pub-night">
                    <Check className="size-3" aria-hidden="true" />
                  </span>
                )}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-pub-on-night">{d.doctorName}</span>
                {sub && <span className="block text-sm text-pub-on-night-dim">{sub}</span>}
              </span>
            </motion.button>
          );
        })}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {chosen && (
          <motion.div
            key={chosen}
            initial={{ opacity: 0, x: reduce ? 0 : 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: reduce ? 0 : -24 }}
            transition={{ duration: reduce ? 0.12 : 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-5"
          >
            <motion.div layout="position" transition={{ duration: reduce ? 0.12 : 0.5, ease: [0.22, 1, 0.36, 1] }}>
              <DoctorProfileCard doctorId={chosen} />
            </motion.div>
            <motion.button
              layout="position"
              transition={{ duration: reduce ? 0.12 : 0.5, ease: [0.22, 1, 0.36, 1] }}
              type="button"
              onClick={onAdvance}
              className={`${btnCls} w-full bg-pub-lime text-pub-night hover:brightness-110 sm:w-auto`}
            >
              Avanzar
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

/** Paso 2: confirmar la asistencia/compromiso con la consulta. Datos de transferencia y comprobante (drag & drop). */
export function PaymentStep({
  payment,
  consulta,
  proof,
  onProof,
  onBack,
  onContinue,
  stagger,
  slideIn,
  btnCls,
}: {
  payment: DoctorPayment;
  consulta?: string;
  proof: PaymentProof | null;
  onProof: (p: PaymentProof | null) => void;
  onBack: () => void;
  onContinue: () => void;
  stagger: Variants;
  slideIn: Variants;
  btnCls: string;
}) {
  const up = useUploadItems();
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const reduce = useReducedMotion();

  function tryContinue() {
    if (!proof) return setMissing(true);
    onContinue();
  }

  async function pick(f: File | undefined) {
    setError(null);
    setMissing(false);
    up.clear();
    onProof(null);
    if (!f) return;
    if (!matchesAccept(f, PROOF_ACCEPT)) return void up.add(f, { status: "error", errorMessage: "Subí un PDF o una imagen (JPG, PNG, WebP)." });
    if (f.size > PROOF_PICK_MAX_BYTES) return void up.add(f, { status: "error", errorMessage: "El archivo pesa demasiado. Elegí uno de menos de 30 MB." });
    const id = up.add(f, { progress: 10 });
    let toSend = f;
    // Si pesa más del límite se comprime en el navegador (como los documentos del panel) antes de subir.
    if (f.size > PROOF_MAX_BYTES) {
      up.patch(id, { progress: 20, message: "Comprimiendo para que entre en el límite…" });
      try {
        toSend = (await compressForUpload(f, PROOF_MAX_BYTES, undefined, (x) => up.patch(id, { progress: 20 + Math.round(x * 30) }))).file;
      } catch (e) {
        return up.patch(id, { status: "error", errorMessage: e instanceof UploadCompressError ? e.message : "No se pudo comprimir el archivo." });
      }
    }
    up.patch(id, { progress: 60, message: "Revisando y subiendo…" });
    const fd = new FormData();
    fd.set("file", toSend);
    fd.set("doctorId", payment.doctorId);
    try {
      const r = await uploadPaymentProof(fd);
      if (r.ok) {
        up.patch(id, { status: "completed", progress: 100, message: undefined });
        onProof(r.proof);
      } else {
        up.patch(id, {
          status: "error",
          errorMessage:
            r.error === "demasiados_intentos"
              ? tooManyMessage("Subiste muchos comprobantes seguidos.", r.retryAfter)
              : r.error === "no_es_comprobante"
                ? "Ese archivo no parece un comprobante de transferencia. Adjuntá la constancia que te da tu banco o billetera."
                : r.error === "destino_distinto"
                  ? `Este comprobante no corresponde a la cuenta de ${payment.doctorName}. Revisá que hayas transferido a los datos indicados.`
                  : r.error === "tipo_no_permitido"
                ? "Ese archivo no es un comprobante válido. Subí un PDF o una imagen."
                : "No pudimos subir el comprobante. Probá de nuevo.",
        });
      }
    } catch {
      up.patch(id, { status: "error", errorMessage: "No pudimos subir el comprobante. Probá de nuevo." });
    }
  }

  return (
    <motion.section aria-labelledby="gate-pay" variants={stagger} initial="hidden" animate="show" className="space-y-5 text-left">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-bold text-pub-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
        <ArrowLeft className="size-4" aria-hidden="true" /> Cambiar profesional
      </button>
      <div className="space-y-2">
        <motion.h2 variants={slideIn} id="gate-pay" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">
          Confirmá tu consulta
        </motion.h2>
        <motion.p variants={slideIn} className="leading-relaxed text-pub-on-night-dim">
          Antes de continuar con tu solicitud de turno, necesitamos confirmar tu asistencia y tu compromiso con la consulta médica
          {consulta ? <> ({consulta})</> : null}. Hacelo con una transferencia a {payment.doctorName}.
        </motion.p>
      </div>
      <motion.div variants={slideIn} className="rounded-xl border border-pub-line-dark bg-pub-night-2 p-4">
        <p className="mb-1 flex items-center gap-2 text-sm font-bold text-pub-lime">
          <ShieldCheck className="size-4" aria-hidden="true" /> Datos para transferir
        </p>
        <CopyRow label="Titular" value={payment.holder} />
        {payment.cuit && <CopyRow label="CUIT / CUIL" value={payment.cuit} shown={fmtCuit(payment.cuit)} />}
        {payment.bank && <CopyRow label="Banco" value={payment.bank} />}
        {payment.account_type && <CopyRow label="Tipo de cuenta" value={payment.account_type} />}
        {payment.account_number && <CopyRow label="Número de cuenta" value={payment.account_number} />}
        {payment.cbu && <CopyRow label="CBU / CVU" value={payment.cbu} />}
        {payment.alias && <CopyRow label="Alias" value={payment.alias} />}
        {payment.note && <p className="mt-2 text-sm text-pub-on-night-dim">{payment.note}</p>}
      </motion.div>
      <motion.div variants={slideIn} className="space-y-2">
        <p className="text-sm font-bold text-pub-on-night">Una vez que realices el pago, adjuntá tu comprobante acá:</p>
        <FileUploadCard
          compact
          tone="dark"
          ariaLabel="Adjuntar el comprobante de pago"
          dropLabel="Elegí tu comprobante o arrastralo acá."
          hint="PDF, JPG, PNG o WebP. Si pesa mucho, se comprime solo."
          accept={PROOF_ACCEPT}
          files={up.items}
          onFilesChange={(fs) => void pick(fs[0])}
          onFileRemove={() => {
            up.clear();
            onProof(null);
          }}
        />
        {error && (
          <p role="alert" className="text-sm text-red-300">
            {error}
          </p>
        )}
        <AnimatePresence>
          {missing && !proof && (
            <motion.div
              key="missing"
              role="alert"
              initial={{ opacity: 0, x: reduce ? 0 : 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.2 } }}
              transition={{ duration: reduce ? 0.12 : 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-start gap-3 rounded-xl border border-red-300/40 bg-red-400/10 p-3 text-sm text-red-200"
            >
              <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <span>No detectamos comprobante de pago para avanzar. Por favor, adjuntá tu comprobante de pago para avanzar a la reserva del turno.</span>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <motion.button
        variants={slideIn}
        type="button"
        onClick={tryContinue}
        className={`${btnCls} w-full bg-pub-lime text-pub-night hover:brightness-110 sm:w-auto`}
      >
        Continuar
        <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
      </motion.button>
    </motion.section>
  );
}
