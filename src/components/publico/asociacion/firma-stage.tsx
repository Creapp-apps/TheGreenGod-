"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { ArrowLeft, Check, ChevronsDown, Loader2 } from "lucide-react";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { SignaturePad } from "./signature-pad";

type Props = {
  doc: DjDocument;
  submitting: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: (firmaPng: string) => void;
  /** La solicitud ya se envió: la hoja firmada se dispersa en hojas sueltas antes del cierre. */
  leaving?: boolean;
  /** El documento ya está firmado: se abre para releerlo SIN perder la firma (se muestra la guardada; «Firmar de nuevo» la reemplaza). */
  signed?: boolean;
  /** La firma guardada (PNG) para mostrarla al releer. Si no está disponible (p. ej. se firmó en otra visita) se avisa que está guardada. */
  savedFirma?: string | null;
  /** Textos de la hoja. Por defecto, los de la declaración jurada; otros documentos (p. ej. la solicitud de membresía) pasan los suyos. */
  labels?: { aria?: string; submit?: string; submitting?: string; lastStep?: string; signHint?: string };
};

// Hojas sueltas que salen disparadas al enviar (determinista: el render tiene que ser puro).
const SHEETS = Array.from({ length: 11 }, (_, i) => {
  const a = (i / 11) * Math.PI * 2 + (i % 3) * 0.4;
  const r = 34 + ((i * 37) % 30);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.75 - 6, rz: ((i * 53) % 160) - 80, rx: ((i * 71) % 180) - 90, ry: ((i * 29) % 180) - 90, s: 0.5 + ((i * 17) % 30) / 100, d: i * 0.035 };
});

function SheetBurst() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center" style={{ perspective: 1200 }}>
      {SHEETS.map((h, i) => (
        <motion.div
          key={i}
          className="absolute flex w-[min(34vw,210px)] flex-col gap-2 rounded-md bg-gradient-to-b from-[#fffef9] to-[#f1eee1] p-4 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.6)]"
          style={{ aspectRatio: "3 / 4", transformStyle: "preserve-3d" }}
          initial={{ x: 0, y: 0, rotateX: 0, rotateY: 0, rotateZ: 0, scale: 1.15, opacity: 1 }}
          animate={{ x: `${h.x}vw`, y: `${h.y}vh`, rotateX: h.rx, rotateY: h.ry, rotateZ: h.rz, scale: h.s, opacity: [1, 1, 0] }}
          transition={{ duration: 1.05, delay: h.d, ease: [0.22, 1, 0.36, 1], opacity: { duration: 1.05, delay: h.d, times: [0, 0.6, 1] } }}
        >
          <span className="h-2 w-2/3 rounded-full bg-[#1d1d1b]/25" />
          {[100, 92, 96, 70, 88, 60].map((w, j) => (
            <span key={j} className="h-1.5 rounded-full bg-[#1d1d1b]/12" style={{ width: `${w}%` }} />
          ))}
          <svg viewBox="0 0 60 24" className="mt-auto h-6 w-16 text-[#1c2a6b]" aria-hidden="true">
            <path d="M2 20 C 10 2, 14 22, 22 8 S 38 18, 44 6 S 54 14, 58 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </motion.div>
      ))}
    </div>
  );
}

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

// Paso de firma: la declaración jurada como una hoja de papel en 3D (se despliega al
// entrar y se inclina suavemente con el mouse). Hay que leerla hasta el final y firmar a
// mano; recién ahí se habilita "Enviar solicitud de asociación".
export function FirmaStage({ doc, submitting, error, onBack, onConfirm, leaving = false, signed = false, savedFirma = null, labels }: Props) {
  const isClient = useIsClient();
  const reduced = prefersReducedMotion();
  const [read, setRead] = useState(false);
  const [firma, setFirma] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  // Releyendo un documento ya firmado: la firma guardada se muestra y se conserva hasta que elija firmar de nuevo.
  const [redo, setRedo] = useState(false);
  const viewing = signed && !redo;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Inclinación 3D según el mouse (se congela mientras se firma).
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const rotateY = useSpring(useTransform(mx, [-1, 1], [-5, 5]), { stiffness: 110, damping: 16 });
  const rotateX = useSpring(useTransform(my, [-1, 1], [4, -4]), { stiffness: 110, damping: 16 });

  function onStagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (reduced || drawing || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set(((e.clientX - r.left) / r.width) * 2 - 1);
    my.set(((e.clientY - r.top) / r.height) * 2 - 1);
  }
  const flatten = () => {
    mx.set(0);
    my.set(0);
  };

  // "Leído": el final del texto entró en pantalla.
  useEffect(() => {
    const root = scrollerRef.current;
    const end = endRef.current;
    if (!root || !end || typeof IntersectionObserver === "undefined") {
      setRead(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setRead(true);
      },
      { root, threshold: 0.6 },
    );
    io.observe(end);
    return () => io.disconnect();
  }, []);

  // Escape vuelve al formulario (sin cerrar todo el modal de atrás).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (!submitting) onBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onBack, submitting]);

  if (!isClient) return null;

  const canSend = !viewing && read && !!firma && !submitting && !leaving;

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={labels?.aria ?? "Declaración jurada: lectura y firma"}
      className="fixed inset-0 z-[110] flex flex-col bg-pub-night/95 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <header className={`flex items-center justify-between gap-3 px-4 py-3 transition-opacity duration-300 sm:px-6 ${leaving ? "pointer-events-none opacity-0" : ""}`}>
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-full border border-pub-line-dark px-4 py-2 text-sm font-medium text-pub-on-night transition hover:border-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:opacity-50"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Volver
        </button>
        <ol className="flex items-center gap-2 text-xs text-pub-on-night-dim sm:text-sm">
          <Step done={read || viewing} n={1} label="Leé el documento" />
          <span aria-hidden="true">›</span>
          <Step done={!!firma || viewing} n={2} label="Firmá" />
          <span aria-hidden="true">›</span>
          <Step done={false} n={3} label={labels?.lastStep ?? "Enviá"} />
        </ol>
      </header>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-2 sm:px-6"
        style={{ perspective: 1500 }}
        onPointerMove={onStagePointerMove}
        onPointerLeave={flatten}
      >
        {/* Hojas apiladas detrás, para dar volumen de "block de papel". */}
        <div aria-hidden="true" className={`pointer-events-none absolute inset-y-6 w-full max-w-[680px] transition-opacity duration-300 sm:inset-y-8 ${leaving ? "opacity-0" : ""}`}>
          <div className="absolute inset-0 -rotate-[1.6deg] rounded-md bg-[#e9e5d6] shadow-lg" />
          <div className="absolute inset-0 rotate-[1.1deg] rounded-md bg-[#f1eee1] shadow-lg" />
        </div>

        <motion.div
          className="relative flex h-full max-h-[820px] w-full max-w-[680px] flex-col py-3 sm:py-4"
          style={{ rotateX: reduced ? 0 : rotateX, rotateY: reduced ? 0 : rotateY, transformStyle: "preserve-3d" }}
          initial={reduced ? { opacity: 0 } : { opacity: 0, rotateX: -62, y: 90, scale: 0.94 }}
          animate={leaving ? (reduced ? { opacity: 0 } : { opacity: 0, rotateX: 16, y: -30, scale: 0.84 }) : reduced ? { opacity: 1 } : { opacity: 1, rotateX: 0, y: 0, scale: 1 }}
          transition={leaving ? { duration: 0.45, ease: [0.4, 0, 1, 1] } : { duration: reduced ? 0.2 : 0.85, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-gradient-to-b from-[#fffef9] to-[#fbf8ef] text-[#1d1d1b] shadow-[0_30px_60px_-20px_rgba(0,0,0,0.65),0_2px_0_rgba(255,255,255,0.6)_inset]">
            <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-8 sm:px-12 sm:py-10">
              <h2 className="text-center font-(family-name:--font-pub-serif) text-lg leading-snug font-bold sm:text-xl">
                <span className="underline decoration-1 underline-offset-4">{doc.title}</span>
                <br />
                <span className="underline decoration-1 underline-offset-4">{doc.subtitle}</span>
              </h2>

              <div className="mt-6 space-y-4 text-[0.95rem] leading-relaxed text-justify font-(family-name:--font-pub-serif)">
                {doc.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                {doc.closing && <p>{doc.closing}</p>}
              </div>

              <div ref={endRef} aria-hidden="true" className="h-px" />

              <div className="mt-6 space-y-3 font-(family-name:--font-pub-serif)">
                <p className="text-sm font-semibold">{doc.signature.label}:</p>
                {viewing ? (
                  <div className="space-y-2">
                    <div className="grid h-40 place-items-center rounded-lg border border-dashed border-[#1d1d1b]/30 bg-white/60">
                      {savedFirma ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={savedFirma} alt="Tu firma guardada" className="max-h-36 max-w-full object-contain" />
                      ) : (
                        <p className="px-4 text-center text-sm text-[#1d1d1b]/70">Tu firma ya está guardada.</p>
                      )}
                    </div>
                    <button type="button" onClick={() => setRedo(true)} className="text-sm text-[#1d1d1b]/70 underline underline-offset-4 hover:text-[#1d1d1b]">Firmar de nuevo</button>
                  </div>
                ) : (
                  <SignaturePad disabled={!read} onChange={setFirma} onDrawingChange={(d) => { setDrawing(d); if (d) flatten(); }} />
                )}
                <p className="text-sm">
                  <span className="font-semibold">Aclaración:</span> {doc.signature.aclaracion}
                </p>
                <p className="text-sm">
                  <span className="font-semibold">DNI:</span> {doc.signature.dni}
                </p>
                {doc.signature.codigo && (
                  <p className="text-sm">
                    <span className="font-semibold">Código de vinculación REPROCANN:</span> {doc.signature.codigo}
                  </p>
                )}
              </div>
            </div>

            {!read && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-[#fbf8ef] via-[#fbf8ef]/90 to-transparent pt-10 pb-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-pub-green-700 px-3 py-1 text-xs font-medium text-white shadow">
                  <ChevronsDown className="size-3.5 motion-safe:animate-bounce" aria-hidden="true" />
                  Seguí leyendo para firmar
                </span>
              </div>
            )}
          </div>
        </motion.div>
        {leaving && !reduced && <SheetBurst />}
      </div>

      <footer className={`flex flex-col items-center gap-2 px-4 pt-2 pb-4 transition-opacity duration-300 sm:pb-5 ${leaving ? "pointer-events-none opacity-0" : ""}`}>
        {error && (
          <p role="alert" className="max-w-xl rounded-md border border-red-500 bg-red-950/60 px-3 py-2 text-center text-sm text-red-200">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={!viewing && !canSend}
          onClick={() => (viewing ? onBack() : firma && onConfirm(firma))}
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:cursor-not-allowed disabled:opacity-45"
        >
          {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {viewing ? "Cerrar" : submitting ? (labels?.submitting ?? "Enviando…") : (labels?.submit ?? "Enviar solicitud de asociación")}
        </button>
        {!viewing && !canSend && !submitting && (
          <p className="text-xs text-pub-on-night-dim">
            {!read ? "Leé el documento completo para habilitar la firma." : (labels?.signHint ?? "Firmá en el recuadro para poder enviar.")}
          </p>
        )}
      </footer>
    </motion.div>,
    document.body,
  );
}

function Step({ n, label, done }: { n: number; label: string; done: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <span
        className={`flex size-5 items-center justify-center rounded-full text-[0.7rem] font-semibold ${
          done ? "bg-pub-lime text-pub-night" : "border border-pub-line-dark text-pub-on-night-dim"
        }`}
      >
        {done ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : n}
      </span>
      <span className={`hidden sm:inline ${done ? "text-pub-on-night" : ""}`}>{label}</span>
    </li>
  );
}
