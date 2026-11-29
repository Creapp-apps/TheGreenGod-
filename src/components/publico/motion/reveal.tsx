"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";
import { prefersReducedMotion } from "@/lib/publico/motion";

type RevealProps = {
  children: ReactNode;
  className?: string;
  /** Retraso en segundos para escalonar reveals. */
  delay?: number;
};

// Revela los children al entrar en viewport. Con reduced-motion activo,
// renderiza el contenido completo y estático (sin animación).
export function Reveal({ children, className, delay = 0 }: RevealProps) {
  if (prefersReducedMotion()) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.5, delay, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}
