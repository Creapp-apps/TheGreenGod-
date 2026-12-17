"use client";

// Tarjeta de membresía coleccionable: ilustración a pantalla completa (galería de `artes.ts`), vertical, con brillo holográfico que
// sigue la inclinación. La marca de la ONG (isotipo y nombre) va SIEMPRE encima; el texto y los sellos los dibuja el código, no la imagen.

import * as React from "react";
import { animate, motion, useInView, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { useBrandIdentity } from "@/components/brand/brand-identity";
import { ARTE_INFO, SELLOS_TOTAL, type Arte } from "@/lib/paciente/artes";

export interface CollectibleCardProps {
  /** Nombre del socio. */
  name: string;
  /** Número de socio. */
  number?: string;
  /** Nombre del plan, arriba a la derecha. */
  tier: string;
  /** Ilustración de fondo. */
  arte: Arte;
  /** Meses seguidos con plan pagado: cada uno gana un sello holográfico (hasta 5). */
  sellos?: number;
  /** Pasa un destello de luz una vez al aparecer. */
  intro?: boolean;
  className?: string;
}

const MAX_TILT = 9; // grados
const SPRING = { stiffness: 170, damping: 20, mass: 0.6 };
/** Borde blanco troquelado alrededor de un PNG con transparencia (varias sombras sin desenfoque en torno al contorno). */
const STICKER_EDGE = "drop-shadow(0.9cqw 0 0 #fff) drop-shadow(-0.9cqw 0 0 #fff) drop-shadow(0 0.9cqw 0 #fff) drop-shadow(0 -0.9cqw 0 #fff) drop-shadow(0 1.2cqw 2cqw rgba(0,0,0,0.45))";
const HOLO = "linear-gradient(115deg, #ff7ad9 0%, #7af0ff 22%, #b6ff7a 44%, #ffe27a 66%, #ff7ad9 88%)";

const subscribeReduced = (cb: () => void) => {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

export function CollectibleCard({ name, number = "0000", tier, arte, sellos = 0, intro = true, className }: CollectibleCardProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const identity = useBrandIdentity();
  const reduce = React.useSyncExternalStore(subscribeReduced, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const logo = identity.markUrl ?? identity.wordmarkUrl;
  const ganados = Math.max(0, Math.min(SELLOS_TOTAL, Math.floor(Number.isFinite(sellos) ? sellos : 0)));

  // Dónde está la luz (0 a 1): maneja la inclinación, el brillo y la lámina holográfica a la vez.
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const sx = useSpring(px, SPRING);
  const sy = useSpring(py, SPRING);
  const rotateY = useTransform(sx, [0, 1], [-MAX_TILT, MAX_TILT]);
  const rotateX = useTransform(sy, [0, 1], [MAX_TILT * 0.8, -MAX_TILT * 0.8]);
  const glareX = useTransform(sx, (v) => `${v * 100}%`);
  const glareY = useTransform(sy, (v) => `${v * 100}%`);
  const foilPos = useTransform([sx, sy], ([x, y]: number[]) => `${(0.9 - x * 0.8) * 100}% ${(0.9 - y * 0.8) * 100}%`);
  const shadowX = useTransform(sx, [0, 1], [10, -10]);
  const shadowY = useTransform(sy, [0, 1], [26, 14]);
  const shadow = useMotionTemplate`0 ${shadowY}px 40px -18px rgba(0,0,0,0.6), ${shadowX}px ${shadowY}px 24px -20px rgba(0,0,0,0.4)`;
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX} ${glareY}, rgba(255,255,255,0.45), transparent 52%)`;

  React.useEffect(() => {
    if (!intro || reduce || !inView) return;
    px.set(0.08);
    py.set(0.3);
    const a = animate(px, [0.08, 0.92, 0.5], { duration: 2.2, ease: [0.45, 0, 0.25, 1], times: [0, 0.7, 1], delay: 0.3 });
    const b = animate(py, [0.3, 0.65, 0.5], { duration: 2.2, ease: [0.45, 0, 0.25, 1], times: [0, 0.7, 1], delay: 0.3 });
    return () => {
      a.stop();
      b.stop();
    };
  }, [intro, reduce, inView, px, py]);

  const move = (event: React.PointerEvent) => {
    if (reduce) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    px.set(Math.min(1, Math.max(0, (event.clientX - r.left) / r.width)));
    py.set(Math.min(1, Math.max(0, (event.clientY - r.top) / r.height)));
  };
  const rest = () => {
    px.set(0.5);
    py.set(0.5);
  };

  const shadowText = { textShadow: "0 1px 2px rgba(0,0,0,0.75), 0 2px 12px rgba(0,0,0,0.6)" } as const;

  return (
    <div
      ref={ref}
      className={cn("w-[300px] max-w-full touch-pan-y select-none [perspective:1000px]", className)}
      onPointerMove={move}
      onPointerLeave={rest}
      onPointerCancel={rest}
      onPointerUp={(e) => e.pointerType !== "mouse" && rest()}
    >
      <motion.div
        role="img"
        aria-label={`Tarjeta ${tier} de ${name}, socio N° ${number}, ilustración ${ARTE_INFO[arte].nombre}`}
        className="relative aspect-[2/3] w-full overflow-hidden bg-black [container-type:inline-size] will-change-transform"
        style={{
          rotateX: reduce ? 0 : rotateX,
          rotateY: reduce ? 0 : rotateY,
          borderRadius: "7% / 4.7%",
          boxShadow: reduce ? "0 22px 40px -18px rgba(0,0,0,0.55)" : shadow,
          transformStyle: "preserve-3d",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- ilustración fija de la galería (public/tarjetas) */}
        <img src={ARTE_INFO[arte].src} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
        <div aria-hidden className="absolute inset-0" style={{ background: "linear-gradient(to bottom, rgba(0,0,0,0.5), transparent 22%, transparent 60%, rgba(0,0,0,0.68))" }} />

        {/* Lámina holográfica y brillo: siguen la inclinación. */}
        <motion.div aria-hidden className="absolute inset-0" style={{ mixBlendMode: "color-dodge", backgroundImage: HOLO, backgroundSize: "300% 300%", backgroundPosition: reduce ? "50% 50%" : foilPos, opacity: 0.22 }} />
        {!reduce && <motion.div aria-hidden className="absolute inset-0 mix-blend-overlay" style={{ backgroundImage: glare }} />}
        <div aria-hidden className="pointer-events-none absolute inset-0" style={{ borderRadius: "inherit", boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.4), inset 0 1px 0 rgba(255,255,255,0.6)" }} />

        <div className="absolute inset-0 flex flex-col justify-between text-white" style={{ padding: "5.5cqw 6cqw" }}>
          <div className="flex items-start justify-between">
            {/* La marca de la ONG es el sticker más grande de la tarjeta: troquelado con borde blanco, como los del arte. */}
            <div data-marca="hero" className="flex flex-col items-start" style={{ transform: "rotate(-5deg)", transformOrigin: "top left", marginTop: "1cqw" }}>
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- isotipo/logotipo de la ONG (URL pública firmada)
                <img src={logo} alt="" style={{ width: "46cqw", height: "auto", maxHeight: "40cqw", objectFit: "contain", filter: STICKER_EDGE }} />
              ) : (
                <span className="font-black uppercase leading-[0.9]" style={{ fontSize: "13cqw", letterSpacing: "-0.02em", color: "#fff", WebkitTextStroke: "0.5cqw #111", paintOrder: "stroke fill", filter: STICKER_EDGE, maxWidth: "52cqw" }}>
                  {identity.name}
                </span>
              )}
              {logo ? (
                <span className="font-extrabold" style={{ fontSize: "5.2cqw", marginTop: "1.6cqw", letterSpacing: "0.02em", ...shadowText }}>{identity.name}</span>
              ) : null}
            </div>
            <span className="font-bold uppercase" style={{ fontSize: "3.1cqw", letterSpacing: "0.2em", marginTop: "0.8cqw", ...shadowText }}>{tier}</span>
          </div>
          <div style={{ ...shadowText, maxWidth: "52%" }}>
            <div className="tabular-nums font-bold" style={{ fontSize: "9cqw", letterSpacing: "-0.01em", lineHeight: 1 }}>{number}</div>
            <div style={{ fontSize: "2.9cqw", opacity: 0.85, marginTop: "3cqw" }}>Miembro</div>
            <div className="font-semibold" style={{ fontSize: "4.4cqw", marginTop: "0.6cqw", lineHeight: 1.15 }}>{name}</div>
            <div className="flex flex-wrap" style={{ gap: "1.8cqw", marginTop: "3.6cqw" }} aria-label={`Sellos de permanencia: ${ganados} de ${SELLOS_TOTAL}`}>
              {Array.from({ length: SELLOS_TOTAL }, (_, i) => (
                <span
                  key={i}
                  data-sello={i < ganados ? "on" : "off"}
                  className="block rounded-full"
                  style={
                    i < ganados
                      ? { width: "6.4cqw", height: "6.4cqw", backgroundImage: "conic-gradient(from 20deg, #ff7ad9, #7af0ff, #b6ff7a, #ffe27a, #ff7ad9)", boxShadow: "0 0 0 0.6cqw rgba(255,255,255,0.85), 0 1px 6px rgba(0,0,0,0.5)" }
                      : { width: "6.4cqw", height: "6.4cqw", border: "0.5cqw dashed rgba(255,255,255,0.7)" }
                  }
                />
              ))}
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

export default CollectibleCard;
