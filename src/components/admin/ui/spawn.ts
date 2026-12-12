/**
 * Entrada/salida suave común para lo que aparece dentro de un panel (filas de una lista, avisos, resúmenes):
 * desliza desde la derecha con fundido y abre su altura. Usar con motion.* dentro de <AnimatePresence initial={false}>
 * y con overflow-hidden en el contenedor animado. Respeta "reducir movimiento" si hay un <MotionConfig reducedMotion="user">.
 */
export const spawn = {
  initial: { opacity: 0, x: 24, height: 0 },
  animate: { opacity: 1, x: 0, height: "auto" },
  exit: { opacity: 0, x: -16, height: 0 },
  transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
} as const;
