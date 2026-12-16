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
};

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

// Paso de firma: la declaración jurada como una hoja de papel en 3D (se despliega al
// entrar y se inclina suavemente con el mouse). Hay que leerla hasta el final y firmar a
// mano; recién ahí se habilita "Enviar solicitud de asociación".
export function FirmaStage({ doc, submitting, error, onBack, onConfirm }: Props) {
  const isClient = useIsClient();
  const reduced = prefersReducedMotion();
  const [read, setRead] = useState(false);
  const [firma, setFirma] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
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

  const canSend = read && !!firma && !submitting;

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Declaración jurada: lectura y firma"
      className="fixed inset-0 z-[110] flex flex-col bg-pub-night/95 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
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
          <Step done={read} n={1} label="Leé el documento" />
          <span aria-hidden="true">›</span>
          <Step done={!!firma} n={2} label="Firmá" />
          <span aria-hidden="true">›</span>
          <Step done={false} n={3} label="Enviá" />
        </ol>
      </header>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-2 sm:px-6"
        style={{ perspective: 1500 }}
        onPointerMove={onStagePointerMove}
        onPointerLeave={flatten}
      >
        {/* Hojas apiladas detrás, para dar volumen de "block de papel". */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-6 w-full max-w-[680px] sm:inset-y-8">
          <div className="absolute inset-0 -rotate-[1.6deg] rounded-md bg-[#e9e5d6] shadow-lg" />
          <div className="absolute inset-0 rotate-[1.1deg] rounded-md bg-[#f1eee1] shadow-lg" />
        </div>

        <motion.div
          className="relative flex h-full max-h-[820px] w-full max-w-[680px] flex-col py-3 sm:py-4"
          style={{ rotateX: reduced ? 0 : rotateX, rotateY: reduced ? 0 : rotateY, transformStyle: "preserve-3d" }}
          initial={reduced ? { opacity: 0 } : { opacity: 0, rotateX: -62, y: 90, scale: 0.94 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, rotateX: 0, y: 0, scale: 1 }}
          transition={{ duration: reduced ? 0.2 : 0.85, ease: [0.16, 1, 0.3, 1] }}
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
                <p>{doc.closing}</p>
              </div>

              <div ref={endRef} aria-hidden="true" className="h-px" />

              <div className="mt-6 space-y-3 font-(family-name:--font-pub-serif)">
                <p className="text-sm font-semibold">{doc.signature.label}:</p>
                <SignaturePad disabled={!read} onChange={setFirma} onDrawingChange={(d) => { setDrawing(d); if (d) flatten(); }} />
                <p className="text-sm">
                  <span className="font-semibold">Aclaración:</span> {doc.signature.aclaracion}
                </p>
                <p className="text-sm">
                  <span className="font-semibold">DNI:</span> {doc.signature.dni}
                </p>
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
      </div>

      <footer className="flex flex-col items-center gap-2 px-4 pt-2 pb-4 sm:pb-5">
        {error && (
          <p role="alert" className="max-w-xl rounded-md border border-red-500 bg-red-950/60 px-3 py-2 text-center text-sm text-red-200">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={!canSend}
          onClick={() => firma && onConfirm(firma)}
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:cursor-not-allowed disabled:opacity-45"
        >
          {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {submitting ? "Enviando…" : "Enviar solicitud de asociación"}
        </button>
        {!canSend && !submitting && (
          <p className="text-xs text-pub-on-night-dim">
            {!read ? "Leé el documento completo para habilitar la firma." : "Firmá en el recuadro para poder enviar."}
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
