"use client";

import { useEffect, useRef } from "react";
import { useDndMonitor } from "@dnd-kit/core";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { CARD_CLASS, CardBody } from "@/components/admin/incorporacion/card";
import type { BoardCard } from "@/app/admin/incorporacion/actions";

export type Grab = { x: number; y: number };

const MAX_TILT = 16; // grados
const TILT_PER_PX_MS = 11; // grados por cada px/ms de velocidad horizontal
const STOP_AFTER_MS = 70; // sin movimiento del puntero, la velocidad vuelve a 0

/**
 * La tarjeta que flota mientras se arrastra. Se comporta como colgada de un gancho en el punto donde la agarraste:
 * pivota desde ahí, se inclina al revés del movimiento (más rápido, más inclinación) y vuelve a su lugar con un resorte
 * que rebota un poco. Con «reducir movimiento» del sistema solo se eleva.
 */
export function DragGhost({
  card,
  now,
  assigneeName,
  grab,
}: {
  card: BoardCard;
  now: number;
  assigneeName: string | null;
  grab: Grab;
}) {
  const reduce = useReducedMotion();
  const velocity = useMotionValue(0); // px/ms, suavizada
  const target = useTransform(velocity, (v) => Math.max(-MAX_TILT, Math.min(MAX_TILT, -v * TILT_PER_PX_MS)));
  const rotate = useSpring(target, { stiffness: 190, damping: 11, mass: 0.9 });
  const last = useRef({ x: 0, t: 0 });
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(idle.current), []);

  useDndMonitor({
    onDragMove({ delta }) {
      const t = performance.now();
      const dt = Math.max(t - last.current.t, 8);
      const instant = (delta.x - last.current.x) / dt;
      last.current = { x: delta.x, t };
      velocity.set(velocity.get() * 0.6 + instant * 0.4);
      clearTimeout(idle.current);
      idle.current = setTimeout(() => velocity.set(0), STOP_AFTER_MS);
    },
    onDragEnd() {
      clearTimeout(idle.current);
      velocity.set(0);
    },
    onDragCancel() {
      clearTimeout(idle.current);
      velocity.set(0);
    },
  });

  return (
    <motion.div
      initial={{ scale: 1 }}
      animate={{ scale: 1.05 }}
      transition={{ type: "spring", stiffness: 420, damping: 22 }}
      style={reduce ? undefined : { rotate, transformOrigin: `${grab.x}px ${grab.y}px` }}
      className={cn(CARD_CLASS, "w-full cursor-grabbing select-none border-neutral-300 shadow-2xl ring-1 ring-black/5")}
    >
      <CardBody card={card} now={now} assigneeName={assigneeName} onAdvance={() => {}} onOpen={() => {}} />
    </motion.div>
  );
}
