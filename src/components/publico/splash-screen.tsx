"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { prefersReducedMotion } from "@/lib/publico/motion";

const SESSION_KEY = "tgg_splash_shown";
const DURATION_MS = 2400;

// Splash de bienvenida: zoom-in del logo sobre fondo oscuro, una vez por sesión
// del navegador. Con prefers-reduced-motion no se muestra. Se puede saltar con
// un clic o la tecla Escape.
export function SplashScreen() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let reduced = false;
    try {
      reduced = prefersReducedMotion();
      if (reduced) return;
      if (sessionStorage.getItem(SESSION_KEY) === "1") return;
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      return;
    }
    setShow(true);
    const t = setTimeout(() => setShow(false), DURATION_MS);
    return () => clearTimeout(t);
  }, []);

  // Bloquea el scroll mientras la splash está visible.
  useEffect(() => {
    if (!show) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShow(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [show]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="splash"
          role="dialog"
          aria-label="Bienvenida a The Green God"
          onClick={() => setShow(false)}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.6, ease: "easeInOut" } }}
          className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden bg-pub-night"
        >
          {/* Resplandor lima detrás del logo. */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-[60vmin] w-[60vmin] rounded-full bg-pub-lime/15 blur-[90px]"
          />
          <motion.div
            initial={{ scale: 0.55, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 1.3, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center"
          >
            <Image
              src="/logo-thegreengod.png"
              alt="The Green God"
              width={800}
              height={614}
              priority
              className="h-auto w-[min(72vw,460px)] drop-shadow-[0_0_48px_rgba(184,242,74,0.28)]"
            />
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7, duration: 0.6 }}
              className="mt-2 text-sm font-medium uppercase tracking-[0.3em] text-pub-on-night-dim"
            >
              Tu ONG más cerca
            </motion.p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
