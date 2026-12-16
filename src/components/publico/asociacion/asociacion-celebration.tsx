"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { prefersReducedMotion } from "@/lib/publico/motion";

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

// Pseudoaleatorio determinista (el render tiene que ser puro): mismo resultado en cada render.
const rand = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const COLORS = ["bg-pub-lime", "bg-pub-lime", "bg-white", "bg-pub-green-600", "bg-pub-green-100"];
// Hojas y papelitos que salen disparados desde el sello y caen con gravedad.
const CONFETTI = Array.from({ length: 44 }, (_, i) => {
  const angle = rand(i + 1) * Math.PI * 2;
  const dist = 140 + rand(i + 50) * 360;
  return {
    dx: Math.cos(angle) * dist,
    dy: Math.sin(angle) * dist * 0.7 - 140,
    fall: 220 + rand(i + 90) * 260,
    rot: (rand(i + 130) - 0.5) * 900,
    size: 8 + Math.round(rand(i + 170) * 10),
    delay: 0.3 + rand(i + 210) * 0.25,
    dur: 2.1 + rand(i + 250) * 1.1,
    color: COLORS[i % COLORS.length],
    leaf: i % 3 !== 0,
  };
});

const STEPS = [
  { t: "Recibimos tu solicitud", d: "Tu declaración jurada firmada ya está con nosotros.", done: true },
  { t: "Revisamos tu documentación", d: "El equipo controla tus documentos y tu firma." },
  { t: "Te contactamos", d: "Nos comunicamos con vos para completar tu alta." },
];

/**
 * Cierre de la solicitud de asociación: pantalla completa, con sello que se dibuja, anillos que se expanden y una lluvia de hojas.
 * Respeta prefers-reduced-motion (queda estático).
 */
export function AsociacionCelebration({
  title = "¡Solicitud enviada!",
  message = "Firmaste tu declaración jurada. En breve nos estaremos comunicando con vos.",
  cta,
  onClose,
}: {
  title?: string;
  message?: string;
  /** Botón hacia un link externo (p. ej. volver al chat de WhatsApp). Sin él, el botón vuelve al inicio. */
  cta?: { label: string; href: string };
  onClose?: () => void;
}) {
  const isClient = useIsClient();
  const router = useRouter();
  const reduced = prefersReducedMotion();
  // Salida suave: la pantalla se funde y se aleja antes de cerrar el modal y volver al inicio (no de golpe).
  const [leaving, setLeaving] = useState(false);
  const left = useRef(false);
  const finish = () => {
    if (left.current) return;
    left.current = true;
    onClose?.();
    router.push("/");
  };
  const leave = () => {
    if (leaving) return;
    if (reduced) return finish();
    setLeaving(true);
  };
  if (!isClient) return null;

  const words = title.split(" ");
  const btn =
    "inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-pub-lime px-10 text-lg font-bold text-pub-night shadow-[0_10px_40px_-8px_rgba(200,241,105,0.55)] transition-[filter] hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pub-lime";
  const btnMotion = reduced ? {} : { whileHover: { scale: 1.06 }, whileTap: { scale: 0.97 }, transition: { type: "spring" as const, stiffness: 380, damping: 24 } };

  return createPortal(
    <motion.div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[120] overflow-y-auto bg-pub-night"
      animate={leaving ? { opacity: 0, scale: 1.04, filter: "blur(10px)" } : { opacity: 1, scale: 1, filter: "blur(0px)" }}
      transition={{ duration: 0.65, ease: [0.4, 0, 0.2, 1] }}
      onAnimationComplete={() => {
        if (leaving) finish();
      }}
    >
      {/* Resplandor de fondo que respira. */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[32%] size-[min(120vw,900px)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(200,241,105,0.28),rgba(200,241,105,0.06)_60%,transparent)]"
        initial={reduced ? false : { opacity: 0, scale: 0.4 }}
        animate={reduced ? { opacity: 1 } : { opacity: [0, 1, 0.75, 1], scale: [0.4, 1.05, 1, 1.06] }}
        transition={reduced ? { duration: 0 } : { duration: 3.2, times: [0, 0.35, 0.7, 1], repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }}
      />

      <div className="relative mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-5 py-12 text-center">
        {/* Sello + anillos + confeti */}
        <div className="relative grid size-52 place-items-center sm:size-60">
          {!reduced &&
            [0, 0.85, 1.7].map((d) => (
              <motion.span
                key={d}
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-pub-lime"
                initial={{ scale: 0.45, opacity: 0 }}
                animate={{ scale: [0.45, 2.4], opacity: [0.7, 0] }}
                transition={{ duration: 2.6, delay: 0.5 + d, repeat: Infinity, ease: "easeOut" }}
              />
            ))}
          {!reduced && (
            <motion.span
              aria-hidden="true"
              className="absolute -inset-3 rounded-full border-2 border-dashed border-pub-lime/45"
              animate={{ rotate: 360 }}
              transition={{ duration: 26, repeat: Infinity, ease: "linear" }}
            />
          )}

          {!reduced &&
            CONFETTI.map((c, i) => (
              <motion.span
                key={i}
                aria-hidden="true"
                className={`absolute left-1/2 top-1/2 ${c.color} ${c.leaf ? "rounded-[0_100%_0_100%]" : "rounded-[2px]"}`}
                style={{ width: c.size, height: c.leaf ? c.size * 1.5 : c.size * 0.7, marginLeft: -c.size / 2, marginTop: -c.size / 2 }}
                initial={{ x: 0, y: 0, opacity: 0, scale: 0.2, rotate: 0 }}
                animate={{ x: [0, c.dx], y: [0, c.dy, c.dy + c.fall], rotate: [0, c.rot], scale: [0.2, 1, 0.9], opacity: [0, 1, 1, 0] }}
                transition={{
                  duration: c.dur,
                  delay: c.delay,
                  x: { duration: c.dur, delay: c.delay, ease: "easeOut" },
                  y: { duration: c.dur, delay: c.delay, times: [0, 0.4, 1], ease: ["easeOut", "easeIn"] },
                  opacity: { duration: c.dur, delay: c.delay, times: [0, 0.08, 0.72, 1] },
                }}
              />
            ))}

          <motion.div
            className="relative grid size-40 place-items-center rounded-full bg-pub-lime shadow-[0_0_80px_rgba(200,241,105,0.55)] sm:size-48"
            initial={reduced ? false : { scale: 0, rotate: -35 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 170, damping: 11, delay: 0.1 }}
          >
            <svg viewBox="0 0 100 100" className="size-24 sm:size-28" aria-hidden="true">
              <motion.path
                d="M26 53 L43 70 L76 33"
                fill="none"
                stroke="#0f2a1e"
                strokeWidth="10"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduced ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={reduced ? { duration: 0 } : { duration: 0.6, delay: 0.55, ease: [0.22, 1, 0.36, 1] }}
              />
            </svg>
          </motion.div>
        </div>

        {/* Título grande, palabra por palabra. */}
        <h1 className="mt-8 font-[family-name:var(--font-oswald)] text-[clamp(44px,9vw,92px)] font-semibold uppercase leading-[0.95] tracking-tight text-pub-on-night">
          {words.map((w, i) => (
            <span key={i} className="mr-[0.25em] inline-block overflow-hidden align-bottom">
              <motion.span
                className={`inline-block ${i === words.length - 1 ? "text-pub-lime" : ""}`}
                initial={reduced ? false : { y: "110%" }}
                animate={{ y: 0 }}
                transition={reduced ? { duration: 0 } : { duration: 0.7, delay: 0.75 + i * 0.12, ease: [0.16, 1, 0.3, 1] }}
              >
                {w}
              </motion.span>
            </span>
          ))}
        </h1>

        <motion.p
          className="mt-5 max-w-xl text-lg text-pub-on-night-dim sm:text-xl"
          initial={reduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.5, delay: 1.15 }}
        >
          {message}
        </motion.p>

        {/* Qué sigue */}
        <ol className="mt-10 grid w-full max-w-2xl gap-3 text-left sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <motion.li
              key={s.t}
              className={`rounded-2xl border p-4 ${s.done ? "border-pub-lime/60 bg-pub-lime/10" : "border-pub-line-dark bg-pub-night-2/60"}`}
              initial={reduced ? false : { opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reduced ? { duration: 0 } : { duration: 0.5, delay: 1.35 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}
            >
              <span className={`grid size-7 place-items-center rounded-full text-sm font-bold ${s.done ? "bg-pub-lime text-pub-night" : "border border-pub-line-dark text-pub-on-night-dim"}`}>
                {s.done ? <Check className="size-4" strokeWidth={3.5} aria-hidden="true" /> : i + 1}
              </span>
              <p className="mt-3 font-semibold text-pub-on-night">{s.t}</p>
              <p className="mt-1 text-sm text-pub-on-night-dim">{s.d}</p>
            </motion.li>
          ))}
        </ol>

        <motion.div
          className="mt-10"
          initial={reduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0 } : { duration: 0.5, delay: 1.8 }}
        >
          {cta ? (
            <motion.a href={cta.href} rel="noopener" className={btn} {...btnMotion}>
              {cta.label}
              <ArrowRight className="size-5" aria-hidden="true" />
            </motion.a>
          ) : (
            <motion.button
              type="button"
              autoFocus
              onClick={leave}
              disabled={leaving}
              className={btn}
              {...btnMotion}
            >
              Volver al inicio
              <motion.span aria-hidden="true" className="inline-flex" animate={leaving ? { x: 10, opacity: 0 } : { x: 0, opacity: 1 }} transition={{ duration: 0.3 }}>
                <ArrowRight className="size-5" />
              </motion.span>
            </motion.button>
          )}
        </motion.div>
      </div>
    </motion.div>,
    document.body,
  );
}
