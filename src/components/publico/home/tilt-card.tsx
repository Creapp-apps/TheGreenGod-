"use client";

import * as React from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { prefersReducedMotion } from "@/lib/publico/motion";

export type TiltCardProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  className?: string;
};

// Adaptado de ParallaxTiltCard (21st.dev): tilt 3D sutil en hover, paleta propia,
// ícono lucide en vez de imagen, con fallback para prefers-reduced-motion.
export function TiltCard({ icon: Icon, title, description, className }: TiltCardProps) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const mx = useSpring(x, { stiffness: 300, damping: 30 });
  const my = useSpring(y, { stiffness: 300, damping: 30 });
  const rotateX = useTransform(my, [-0.5, 0.5], ["11deg", "-11deg"]);
  const rotateY = useTransform(mx, [-0.5, 0.5], ["-11deg", "11deg"]);
  const tzIcon = useTransform(my, [-0.5, 0.5], [-16, 16]);

  const reduced = prefersReducedMotion();

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    if (reduced) return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - r.left) / r.width - 0.5);
    y.set((e.clientY - r.top) / r.height - 0.5);
  }
  function handleLeave() {
    x.set(0);
    y.set(0);
  }

  const inner = (
    <>
      <motion.div
        style={reduced ? undefined : { transform: "translateZ(40px)", translateY: tzIcon }}
        className="flex size-12 items-center justify-center rounded-xl border border-pub-line-dark bg-pub-night text-pub-lime"
      >
        <Icon className="size-6" aria-hidden="true" />
      </motion.div>
      <div style={reduced ? undefined : { transform: "translateZ(24px)" }}>
        <h3 className="mt-5 text-lg font-semibold text-pub-on-night">{title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-pub-on-night-dim">{description}</p>
      </div>
    </>
  );

  const cardClass = cn(
    "relative flex h-full flex-col max-sm:items-center max-sm:text-center rounded-2xl border border-pub-line-dark bg-gradient-to-br from-pub-night-2 to-pub-night p-6 shadow-lg shadow-black/20",
    className,
  );

  if (reduced) {
    return <div className={cardClass}>{inner}</div>;
  }

  return (
    <div style={{ perspective: "1000px" }}>
      <motion.div
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
        className={cardClass}
      >
        {inner}
      </motion.div>
    </div>
  );
}
