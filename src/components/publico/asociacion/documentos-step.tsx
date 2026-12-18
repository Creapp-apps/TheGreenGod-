"use client";

import { mmss } from "@/lib/publico/wait";
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BadgeCheck, BookOpen, Camera, Check, Copy, Lock, MapPinHouse, FileSignature, IdCard, RotateCcw, ShieldCheck, TriangleAlert } from "lucide-react";
import { confirmCultivoByToken, unconfirmCultivoByToken, uploadDocByToken } from "@/app/(public)/asociarme/firmar/[token]/actions";
import { DOC_SLOTS, isCredencialKind, type DocKind } from "@/lib/asociacion/documentos";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { PROOF_ACCEPT, PROOF_MAX_BYTES, PROOF_PICK_MAX_BYTES } from "@/lib/turnos/payment-proof";
import { matchesAccept } from "@/components/ui/file-upload-card";
import { cn } from "@/lib/utils";
import { HoldToConfirmButton } from "@/components/admin/ui/hold-to-confirm-button";

type Slot = { status: "empty" | "queued" | "busy" | "done" | "error"; name?: string; progress: number; message?: string; error?: string; /** Cuándo (ms) se puede reintentar tras un límite de intentos: se muestra una cuenta regresiva. */ retryAt?: number; preview?: string; /** El archivo trae frente y dorso: el dorso no se pide. */ both?: boolean; /** Advertencia (no bloquea): el cultivo de la credencial no coincide con el de la ONG. */ aviso?: string };
const EMPTY: Slot = { status: "empty", progress: 0 };

const ICONS: Record<DocKind, typeof IdCard> = {
  consentimiento: FileSignature,
  dni_frente: IdCard,
  dni_dorso: IdCard,
  credencial_frente: BadgeCheck,
  credencial_dorso: BadgeCheck,
};

const ERRORS: Record<string, string> = {
  demasiados_intentos: "Subiste muchos archivos seguidos. Esperá unos minutos y probá de nuevo.",
  limite_diario: "Hoy llegamos al máximo de documentos que podemos recibir. Escribinos y te ayudamos a completar tu alta.",
  tipo_no_permitido: "Ese archivo no es válido. Subí una foto (JPG, PNG, WebP) o un PDF.",
  enlace_invalido: "El enlace venció. Pedile a nuestro asistente uno nuevo.",
  archivo_grande: "El archivo pesa demasiado. Probá con otra foto.",
  documento_incorrecto: "Este archivo no parece ser el documento que pedimos. Revisá que sea el correcto y probá de nuevo.",
  cultivo_pendiente: "Primero actualizá el domicilio de cultivo en tu REPROCANN y confirmalo arriba.",
};

/** Cara que puede venir junto a esta en un mismo archivo. */
const PAIRED: Partial<Record<DocKind, DocKind>> = { credencial_frente: "credencial_dorso" };

const spring = { type: "spring", stiffness: 420, damping: 24 } as const;

/** Anillo de avance: se llena con un resorte y se pone lima al completar los cinco. */
function Ring({ done, total }: { done: number; total: number }) {
  const full = done === total;
  return (
    <div className="relative grid size-16 shrink-0 place-items-center" role="img" aria-label={`${done} de ${total} documentos subidos`}>
      <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
        <circle cx="32" cy="32" r="27" fill="none" strokeWidth="5" className="stroke-pub-on-night/10" />
        <motion.circle
          cx="32"
          cy="32"
          r="27"
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          className="stroke-pub-lime"
          initial={false}
          animate={{ pathLength: done / total }}
          // Con resorte, al bajar a 0 «rebota» a un valor negativo: el trazo se vuelve inválido y el aro se ve entero un instante.
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-pub-serif text-lg font-semibold text-pub-on-night">
        <AnimatePresence mode="wait" initial={false}>
          {full ? (
            <motion.span key="ok" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.3, opacity: 0 }} transition={{ duration: 0.18 }}>
              <Check className="size-7 text-pub-lime" strokeWidth={3} />
            </motion.span>
          ) : (
            <motion.span key={done} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} transition={{ duration: 0.18 }}>
              {done}/{total}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
    </div>
  );
}

/** Segundos que faltan para `retryAt` (se actualiza cada segundo). null si no hay espera. */
function useCountdown(retryAt: number | undefined): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!retryAt) return;
    const tick = () => setLeft(Math.max(0, Math.ceil((retryAt - Date.now()) / 1000)));
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [retryAt]);
  return retryAt ? left : null;
}

function SlotCard({ index, kind, slot, onPick, locked = false }: { index: number; kind: DocKind; slot: Slot; onPick: (f: File | undefined) => void; locked?: boolean }) {
  const reduce = useReducedMotion();
  const meta = DOC_SLOTS.find((s) => s.kind === kind)!;
  const Icon = ICONS[kind];
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const busy = slot.status === "busy" || slot.status === "queued" || locked;
  const done = slot.status === "done";
  const wait = useCountdown(slot.retryAt);
  const waiting = slot.status === "error" && wait !== null && wait > 0;

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!busy && !waiting) onPick(e.dataTransfer.files?.[0]);
  };

  return (
    <motion.li
      layout={!reduce}
      initial={reduce ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
      transition={{ delay: reduce ? 0 : 0.06 * index, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn(
        "relative overflow-hidden rounded-2xl border p-3.5 text-left transition-colors sm:p-4",
        locked ? "border-pub-line-dark bg-pub-night/20 opacity-60" : done ? "border-pub-lime/60 bg-pub-lime/[0.07]" : slot.status === "error" ? "border-red-400/50 bg-red-400/[0.06]" : over ? "border-pub-lime bg-pub-lime/10" : "border-dashed border-pub-line-dark bg-pub-night/40",
      )}
    >
      <input ref={input} type="file" accept={PROOF_ACCEPT} className="sr-only" tabIndex={-1} aria-label={meta.label} onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="flex items-center gap-3.5">
        <div className="relative size-14 shrink-0">
          <motion.div
            className={cn("grid size-14 place-items-center overflow-hidden rounded-xl", done ? "bg-pub-lime text-pub-night" : "bg-pub-on-night/10 text-pub-on-night")}
            animate={done && !reduce ? { scale: [1, 1.12, 1] } : { scale: 1 }}
            transition={{ duration: 0.45 }}
          >
            {done && slot.preview ? (
              // Vista previa local: el archivo que eligió la persona, sin pasar por el servidor.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={slot.preview} alt="" className="size-full object-cover" />
            ) : (
              (locked ? <Lock className="size-6" aria-hidden /> : <Icon className="size-6" aria-hidden />)
            )}
          </motion.div>
          <AnimatePresence>
            {done && (
              <motion.span
                key="tick"
                initial={reduce ? false : { scale: 0, rotate: -40 }}
                animate={{ scale: 1, rotate: 0 }}
                exit={{ scale: 0 }}
                transition={spring}
                className="absolute -bottom-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-pub-lime text-pub-night ring-2 ring-pub-night"
              >
                <Check className="size-3.5" strokeWidth={3.5} aria-hidden />
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="min-w-0 flex-1">
          <p className="font-semibold text-pub-on-night">{meta.label}</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={slot.status + (slot.message ?? "")}
              initial={reduce ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              className={cn("text-sm leading-snug", done || busy ? "truncate" : "", slot.status === "error" ? "text-red-300" : done ? "text-pub-lime" : "text-pub-on-night-dim")}
              role={slot.status === "error" ? "alert" : undefined}
            >
              {locked ? "Primero actualizá tu REPROCANN (paso de arriba)." : slot.status === "error" ? (slot.retryAt && wait !== null ? (wait > 0 ? `Subiste muchos archivos seguidos. Podés reintentar en ${mmss(wait)}.` : "Ya podés reintentar.") : slot.error) : done ? (slot.name ?? "Listo") : busy ? (slot.message ?? "Subiendo…") : meta.hint}
            </motion.p>
          </AnimatePresence>
          {done && slot.both && <p className="mt-0.5 text-xs text-pub-on-night-dim">Detectamos el frente y el dorso en este archivo: no hace falta subir el dorso.</p>}
        </div>

        {!busy && !locked && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={waiting}
            className={cn(
              waiting && "cursor-not-allowed opacity-60",
              "inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime",
              done ? "border border-pub-line-dark text-pub-on-night-dim hover:text-pub-on-night" : "bg-pub-lime text-pub-night hover:brightness-95",
            )}
          >
            {done ? <RotateCcw className="size-4" aria-hidden /> : slot.status === "error" ? <TriangleAlert className="size-4" aria-hidden /> : <Camera className="size-4" aria-hidden />}
            <span>{done ? "Cambiar" : waiting ? mmss(wait) : slot.status === "error" ? "Reintentar" : "Subir"}</span>
          </button>
        )}
      </div>

      {done && slot.aviso && (
        <div role="alert" className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-400/50 bg-amber-400/10 p-3 text-sm text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
          <p><strong className="font-semibold text-amber-200">Advertencia:</strong> {slot.aviso}</p>
        </div>
      )}

      {/* Barra de avance: una franja lima que se desliza mientras sube. */}
      <AnimatePresence>
        {busy && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 6 }} exit={{ opacity: 0, height: 0 }} className="mt-3 overflow-hidden rounded-full bg-pub-on-night/10">
            <motion.div className="h-full rounded-full bg-pub-lime" initial={false} animate={{ width: `${Math.max(slot.progress, 6)}%` }} transition={{ ease: "easeOut", duration: 0.4 }} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

/** Paso obligatorio antes de subir la credencial: poner la dirección de cultivo de la ONG en el REPROCANN. */
function CultivoStep({ address, confirmed, busy, error, onConfirm, onUnconfirm }: { address: string; confirmed: boolean; busy: boolean; error: boolean; onConfirm: () => void; onUnconfirm: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }).catch(() => {});
  };
  return (
    <div className={cn("rounded-2xl border p-4 text-left sm:p-5", confirmed ? "border-pub-lime/60 bg-pub-lime/[0.07]" : "border-pub-lime bg-pub-lime/10")}>
      <div className="flex items-start gap-3">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", confirmed ? "bg-pub-lime text-pub-night" : "bg-pub-on-night/10 text-pub-on-night")}>
          {confirmed ? <Check className="size-6" strokeWidth={3} aria-hidden /> : <MapPinHouse className="size-6" aria-hidden />}
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-pub-on-night">Primero: cambiá el lugar de cultivo en tu REPROCANN</p>
          <p className="mt-1 text-sm text-pub-on-night-dim">Es obligatorio, igual que subir la credencial. Si tu REPROCANN no tiene esta dirección como lugar de cultivo, no podemos darte el alta.</p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-pub-night/60 px-4 py-3">
        <p className="min-w-0 break-words font-pub-serif text-lg font-semibold text-pub-on-night">{address}</p>
        <button type="button" onClick={copy} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-pub-line-dark px-3.5 text-sm font-semibold text-pub-on-night transition hover:bg-pub-on-night/10 active:scale-95">
          <Copy className="size-4" aria-hidden />
          {copied ? "Copiada" : "Copiar"}
        </button>
      </div>
      <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-pub-on-night-dim">
        <li>Entrá a tu cuenta de REPROCANN.</li>
        <li>Editá el lugar de cultivo y poné la dirección de arriba.</li>
        <li>Descargá la credencial actualizada: esa es la que tenés que subir.</li>
      </ol>
      <label className={cn("mt-4 flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pub-lime", confirmed ? "border-pub-lime/60 text-pub-on-night" : "border-pub-line-dark text-pub-on-night", busy && "cursor-wait opacity-80")}>
        <input type="checkbox" checked={confirmed} disabled={busy} onChange={(e) => (e.target.checked ? onConfirm() : onUnconfirm())} className="peer sr-only" />
        <span aria-hidden className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2 transition-colors duration-200", confirmed ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-on-night/40 bg-transparent")}>
          <motion.span initial={false} animate={confirmed ? { scale: 1, opacity: 1 } : { scale: 0.4, opacity: 0 }} transition={{ type: "spring", stiffness: 520, damping: 26 }} className="grid place-items-center">
            <Check className="size-3.5" strokeWidth={3.5} />
          </motion.span>
        </span>
        <span>Ya actualicé el domicilio de cultivo en mi REPROCANN con esa dirección.</span>
      </label>
      {error && <p role="alert" className="mt-2 text-sm text-red-300">No pudimos guardarlo. Probá de nuevo.</p>}
    </div>
  );
}

/** Advertencia (no bloquea) cuando el lugar de cultivo de la credencial subida no es el de la ONG: explica la causa y lleva a la guía. */
function CultivoMismatchNotice({ message, onClose }: { message: string; onClose: () => void }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center p-4" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <button type="button" aria-label="Cerrar advertencia" onClick={onClose} className="absolute inset-0 cursor-default bg-black/65 backdrop-blur-sm" />
      <motion.div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cultivo-warn-title"
        aria-describedby="cultivo-warn-desc"
        className="relative w-full max-w-sm rounded-3xl border border-amber-400/60 bg-pub-night-2 p-7 text-center shadow-2xl"
        initial={reduce ? false : { opacity: 0, scale: 0.9, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 8 }}
        transition={spring}
      >
        <motion.span className="mx-auto grid size-14 place-items-center rounded-full bg-amber-400 text-pub-night" initial={reduce ? false : { scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...spring, delay: 0.1 }}>
          <TriangleAlert className="size-7" aria-hidden />
        </motion.span>
        <p className="mt-4 text-xs font-bold uppercase tracking-widest text-amber-300">Advertencia</p>
        <h3 id="cultivo-warn-title" className="mt-1 font-pub-serif text-xl font-semibold text-pub-on-night">El lugar de cultivo no coincide</h3>
        <p id="cultivo-warn-desc" className="mt-2 text-pub-on-night-dim">{message}</p>
        <p className="mt-3 font-semibold text-pub-on-night">Mirá la guía detallada para realizar este trámite acá:</p>
        <a
          href="/guias/domicilio-cultivo"
          target="_blank"
          rel="noreferrer"
          autoFocus
          className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-pub-lime px-8 text-base font-bold text-pub-night shadow-lg shadow-pub-lime/20 transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
        >
          <BookOpen className="size-5" aria-hidden />
          Ver la guía paso a paso
        </a>
        <button type="button" onClick={onClose} className="mt-3 text-sm text-pub-on-night-dim underline underline-offset-4 hover:text-pub-on-night">
          Entendido, continúo igual
        </button>
      </motion.div>
    </motion.div>
  );
}

/**
 * Aviso central al elegir «los envío después»: firmar sin toda la documentación es una decisión consciente, así que hay que
 * MANTENER apretado «CONFIRMAR» 3 segundos. Dice qué falta y qué pasa si se sigue igual.
 */
function SkipNotice({ faltan, onClose, onContinue }: { faltan: string[]; onClose: () => void; onContinue: () => void }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center p-4" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <button type="button" aria-label="Cerrar aviso" onClick={onClose} className="absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm" />
      <motion.div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="skip-title"
        className="relative w-full max-w-sm rounded-3xl border border-amber-400/40 bg-pub-night-2 p-7 text-center shadow-2xl"
        initial={reduce ? false : { opacity: 0, y: 64, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: 32, scale: 0.97 }}
        transition={spring}
      >
        <motion.span className="mx-auto grid size-14 place-items-center rounded-full bg-amber-400 text-pub-night" initial={reduce ? false : { scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...spring, delay: 0.1 }}>
          <TriangleAlert className="size-7" aria-hidden />
        </motion.span>
        <h3 id="skip-title" className="mt-4 font-pub-serif text-xl font-semibold text-pub-on-night">¿Firmar sin toda la documentación?</h3>
        <p className="mt-2 text-pub-on-night-dim">
          Tu solicitud va a quedar <strong className="text-pub-on-night">incompleta</strong> y no podemos darte el alta hasta recibir lo que falta. El equipo te va a escribir para pedírtelo.
        </p>
        {faltan.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-left text-sm text-pub-on-night">
            {faltan.map((f) => (
              <li key={f} className="flex items-start gap-2">
                <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-400" />
                {f}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-pub-on-night-dim">Para confirmar que querés seguir igual, mantené apretado el botón 3 segundos.</p>
        <div className="mt-3 flex flex-col gap-3">
          <HoldToConfirmButton
            label="CONFIRMAR"
            holdingLabel="Seguí apretando…"
            className="min-h-12 w-full rounded-full border-amber-400/60 bg-amber-400/10 text-base text-amber-200 hover:bg-amber-400/20 focus-visible:outline-amber-400"
            fillClassName="bg-amber-500"
            icon={<FileSignature className="size-4" />}
            onConfirm={onContinue}
          />
          <button type="button" autoFocus onClick={onClose} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pub-lime px-8 text-base font-semibold text-pub-night transition hover:brightness-95 active:scale-[.98]">
            Prefiero subirlos ahora
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/**
 * Paso previo a la firma: la persona sube sus documentos (consentimiento, DNI y credencial REPROCANN, frente y dorso).
 * Los archivos se suben de a uno (el servidor anota cada uno en el borrador) y quedan guardados aunque cierre la página.
 */
export type DocUploadResult = { ok: true; name: string; doc?: { file: string; name: string }; /** El mismo archivo trae también la otra cara (frente y dorso juntos). */ tambien?: DocKind; /** Advertencia sin bloqueo: el cultivo de la credencial no es el de la ONG. */ aviso?: { leido: string } } | { ok: false; error: string; /** Segundos hasta poder reintentar. */ retryAfter?: number };

export function DocumentosStep({ token = "", code, initial, cultivo = null, onDone, extra, kinds, upload, confirmCultivo: confirmCultivoFn, unconfirmCultivo: unconfirmCultivoFn, initialBoth, onUploaded }: {
  token?: string;
  code?: string;
  initial: Partial<Record<DocKind, { name: string }>>;
  cultivo?: { address: string | null; confirmedAt: string | null } | null;
  onDone: () => void;
  /** Un documento más que se firma en vez de subirse (la solicitud de membresía): va al final de la lista, cuenta en el avance y tiene que estar hecho para seguir. */
  extra?: { node: ReactNode; done: boolean };
  /** Qué documentos se piden (por defecto los cinco). */
  kinds?: DocKind[];
  /** Cómo se sube cada archivo. Por defecto, al borrador del enlace de firma (`token`). */
  upload?: (kind: DocKind, form: FormData) => Promise<DocUploadResult>;
  /** Cómo se confirma el cambio de cultivo. Por defecto, en el borrador del enlace. */
  confirmCultivo?: () => Promise<{ ok: boolean }>;
  /** Cómo se desmarca la confirmación. Por defecto, en el borrador del enlace. */
  unconfirmCultivo?: () => Promise<{ ok: boolean }>;
  /** Caras que ya vinieron en el mismo archivo que el frente (no se piden aparte). */
  initialBoth?: DocKind[];
  /** Aviso al subir bien un archivo (el formulario web guarda la referencia hasta firmar). */
  onUploaded?: (kind: DocKind, doc: { file: string; name: string } | undefined) => void;
}) {
  const ALL_SLOTS = kinds ? DOC_SLOTS.filter((s) => kinds.includes(s.kind)) : DOC_SLOTS;
  const reduce = useReducedMotion();
  const [slots, setSlots] = useState<Record<DocKind, Slot>>(() => Object.fromEntries(ALL_SLOTS.map((s) => [s.kind, initial[s.kind] ? { status: "done", progress: 100, name: initial[s.kind]!.name, both: initialBoth?.includes(s.kind) || undefined } : EMPTY])) as Record<DocKind, Slot>);
  // Caras que ya vinieron en el mismo archivo que el frente: no se piden ni cuentan aparte.
  const [covered, setCovered] = useState<DocKind[]>(initialBoth ?? []);
  const SLOTS = ALL_SLOTS.filter((s) => !covered.includes(s.kind));
  const coveredRef = useRef(covered);
  useEffect(() => {
    coveredRef.current = covered;
  }, [covered]);
  const [notice, setNotice] = useState(false);
  // Advertencia modal (no bloquea) cuando el cultivo de la credencial no coincide con el de la ONG.
  const [cultivoWarn, setCultivoWarn] = useState<string | null>(null);
  // Paso previo obligatorio (si la ONG cargó su dirección de cultivo): hasta confirmarlo, las credenciales quedan bloqueadas.
  const cultivoAddress = cultivo?.address ?? null;
  const [cultivoOk, setCultivoOk] = useState(Boolean(cultivo?.confirmedAt));
  const [cultivoBusy, setCultivoBusy] = useState(false);
  const [cultivoError, setCultivoError] = useState(false);
  const confirmCultivo = async () => {
    setCultivoBusy(true);
    setCultivoError(false);
    try {
      const r = await (confirmCultivoFn ? confirmCultivoFn() : confirmCultivoByToken(token, code));
      if (r.ok) setCultivoOk(true);
      else setCultivoError(true);
    } catch {
      setCultivoError(true);
    } finally {
      setCultivoBusy(false);
    }
  };
  // Se puede destildar: la confirmación es una declaración de la persona y tiene que poder retractarla.
  const unconfirmCultivo = async () => {
    setCultivoBusy(true);
    setCultivoError(false);
    try {
      const r = await (unconfirmCultivoFn ? unconfirmCultivoFn() : unconfirmCultivoByToken(token, code));
      if (r.ok) setCultivoOk(false);
      else setCultivoError(true);
    } catch {
      setCultivoError(true);
    } finally {
      setCultivoBusy(false);
    }
  };
  const gated = Boolean(cultivoAddress) && !cultivoOk;
  const queue = useRef<Promise<void>>(Promise.resolve());
  const previews = useRef<Partial<Record<DocKind, string>>>({});
  useEffect(() => () => Object.values(previews.current).forEach((u) => u && URL.revokeObjectURL(u)), []);

  const patch = useCallback((kind: DocKind, p: Partial<Slot>) => setSlots((s) => ({ ...s, [kind]: { ...s[kind], ...p } })), []);
  const doneCount = SLOTS.filter((s) => slots[s.kind].status === "done").length + (cultivoAddress && cultivoOk ? 1 : 0) + (extra?.done ? 1 : 0);
  const total = SLOTS.length + (cultivoAddress ? 1 : 0) + (extra ? 1 : 0);
  const faltan = [
    ...SLOTS.filter((x) => slots[x.kind].status !== "done").map((x) => x.label),
    ...(cultivoAddress && !cultivoOk ? ["Confirmar el cambio de lugar de cultivo en tu REPROCANN"] : []),
    ...(extra && !extra.done ? ["Firmar la solicitud de membresía"] : []),
  ];
  const anyBusy = SLOTS.some((s) => slots[s.kind].status === "busy" || slots[s.kind].status === "queued");

  const run = useCallback(
    async (kind: DocKind, f: File) => {
      patch(kind, { status: "busy", progress: 10, message: "Preparando…", error: undefined, retryAt: undefined });
      let toSend = f;
      if (f.size > PROOF_MAX_BYTES) {
        patch(kind, { message: "Achicando la foto…", progress: 15 });
        try {
          toSend = (await compressForUpload(f, PROOF_MAX_BYTES, undefined, (x) => patch(kind, { progress: 15 + Math.round(x * 35) }))).file;
        } catch (e) {
          return patch(kind, { status: "error", error: e instanceof UploadCompressError ? e.message : "No pudimos preparar el archivo. Probá con otro." });
        }
      }
      patch(kind, { message: "Subiendo…", progress: 55 });
      // El servidor no informa avance: la franja sube sola hasta el 90 % y se completa cuando responde.
      const tick = setInterval(() => setSlots((s) => (s[kind].status === "busy" && s[kind].progress < 90 ? { ...s, [kind]: { ...s[kind], progress: s[kind].progress + 5 } } : s)), 220);
      try {
        const fd = new FormData();
        fd.set("file", toSend);
        const r: DocUploadResult = upload ? await upload(kind, fd) : await uploadDocByToken(token, kind, fd, code);
        if (r.ok) {
          const avisoMsg = r.aviso ? `El lugar de cultivo de tu credencial${r.aviso.leido ? ` (${r.aviso.leido})` : ""} no coincide con el de la ONG${cultivoAddress ? ` (${cultivoAddress})` : ""}. Podés continuar igual: el equipo te va a ayudar a actualizarlo en tu REPROCANN.` : undefined;
          const old = previews.current[kind];
          if (old) URL.revokeObjectURL(old);
          const preview = f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined;
          previews.current[kind] = preview;
          patch(kind, { status: "done", progress: 100, name: r.name || f.name, preview, message: undefined, both: Boolean(r.tambien), aviso: avisoMsg });
          if (avisoMsg) setCultivoWarn(avisoMsg);
          onUploaded?.(kind, r.doc);
          const other = PAIRED[kind];
          if (r.tambien) {
            // Frente y dorso en el mismo archivo: el dorso queda cubierto y deja de pedirse.
            patch(r.tambien, { status: "done", progress: 100, name: r.name || f.name, preview: undefined, message: undefined, error: undefined });
            setCovered((c) => (c.includes(r.tambien!) ? c : [...c, r.tambien!]));
            onUploaded?.(r.tambien, r.doc);
          } else if (other && coveredRef.current.includes(other)) {
            // Reemplazó el archivo por uno de una sola cara: el dorso vuelve a pedirse.
            patch(other, { ...EMPTY });
            onUploaded?.(other, undefined);
            setCovered((c) => c.filter((k) => k !== other));
          }
        } else patch(kind, { status: "error", error: ERRORS[r.error] ?? "No pudimos subir el documento. Probá de nuevo.", retryAt: r.retryAfter ? Date.now() + r.retryAfter * 1000 : undefined });
      } catch {
        patch(kind, { status: "error", error: "No pudimos subir el documento. Probá de nuevo." });
      } finally {
        clearInterval(tick);
      }
    },
    [token, code, patch, upload, onUploaded, cultivoAddress, setCultivoWarn],
  );

  const pick = useCallback(
    (kind: DocKind, f: File | undefined) => {
      if (!f) return;
      if (gated && isCredencialKind(kind)) return patch(kind, { status: "error", error: ERRORS.cultivo_pendiente });
      if (!matchesAccept(f, PROOF_ACCEPT)) return patch(kind, { status: "error", error: "Subí una foto (JPG, PNG, WebP) o un PDF." });
      if (f.size > PROOF_PICK_MAX_BYTES) return patch(kind, { status: "error", error: "El archivo pesa demasiado. Elegí uno de menos de 30 MB." });
      patch(kind, { status: "queued", progress: 4, message: "En cola…", error: undefined });
      // De a uno: cada subida lee y reescribe el borrador, y en paralelo se pisarían entre sí.
      queue.current = queue.current.then(() => run(kind, f));
    },
    [patch, run, gated],
  );

  return (
    <div className="text-left">
      <div className="flex items-center gap-4">
        <Ring done={doneCount} total={total} />
        <div>
          <h2 className="font-pub-serif text-xl font-semibold text-pub-on-night sm:text-2xl">Subí tus documentos</h2>
          <p className="mt-1 text-sm text-pub-on-night-dim">Una foto clara de cada uno alcanza. Los usamos para tu alta en REPROCANN.</p>
        </div>
      </div>

      {cultivoAddress && (
        <div className="mt-6">
          <CultivoStep address={cultivoAddress} confirmed={cultivoOk} busy={cultivoBusy} error={cultivoError} onConfirm={confirmCultivo} onUnconfirm={unconfirmCultivo} />
        </div>
      )}

      <ul className="mt-4 grid gap-3">
        <AnimatePresence initial={false}>
          {SLOTS.map((s, i) => (
            <SlotCard key={s.kind} index={i} kind={s.kind} slot={slots[s.kind]} locked={gated && isCredencialKind(s.kind) && slots[s.kind].status !== "done"} onPick={(f) => pick(s.kind, f)} />
          ))}
        </AnimatePresence>
        {extra?.node}
      </ul>

      <p className="mt-4 flex items-center gap-2 text-xs text-pub-on-night-dim">
        <ShieldCheck className="size-4 shrink-0 text-pub-lime" aria-hidden />
        Tus documentos se guardan cifrados y solo los ve el equipo que gestiona tu alta.
      </p>

      <div className="mt-6 flex flex-col items-center gap-3">
        <motion.button
          type="button"
          onClick={onDone}
          disabled={doneCount < total || anyBusy}
          whileHover={reduce || doneCount < total || anyBusy ? undefined : { scale: 1.05 }}
          whileTap={reduce || doneCount < total || anyBusy ? undefined : { scale: 0.97 }}
          transition={{ type: "spring", stiffness: 380, damping: 26 }}
          className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pub-lime px-8 text-base font-semibold text-pub-night transition-[filter,opacity] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
        >
          Continuar a la firma
        </motion.button>
        <button type="button" onClick={() => setNotice(true)} disabled={anyBusy} className="text-sm text-pub-on-night-dim underline underline-offset-4 hover:text-pub-on-night disabled:opacity-40">
          {doneCount === total ? "" : "No los tengo ahora, los envío después"}
        </button>
      </div>
      <AnimatePresence>{notice && <SkipNotice faltan={faltan} onClose={() => setNotice(false)} onContinue={onDone} />}</AnimatePresence>
      <AnimatePresence>{cultivoWarn && <CultivoMismatchNotice message={cultivoWarn} onClose={() => setCultivoWarn(null)} />}</AnimatePresence>
      <p className="sr-only" aria-live="polite">{doneCount} de {total} documentos subidos</p>
    </div>
  );
}
