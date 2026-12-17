"use client";

// Tarjeta de membresía coleccionable: ilustración a pantalla completa (galería de `artes.ts`), vertical, con brillo holográfico que
// sigue la inclinación. La marca de la ONG (isotipo y nombre) va SIEMPRE encima; el texto y los sellos los dibuja el código, no la imagen.

import * as React from "react";
import { animate, motion, useInView, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { useBrandIdentity } from "@/components/brand/brand-identity";
import { ARTE_INFO, SELLOS_TOTAL, type Arte } from "@/lib/paciente/artes";
import { logoBounds, type LogoBounds } from "@/lib/brand/logo-bounds";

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
/** Realce suave del logo sobre cualquier arte: un resplandor claro muy leve (se lee sobre fondos oscuros) y una sombra (sobre fondos claros). Sin borde ni fondo. */
const LOGO_LIFT = "drop-shadow(0 0 1.6cqw rgba(255,255,255,0.28)) drop-shadow(0 1cqw 2.2cqw rgba(0,0,0,0.5))";
const HOLO = "linear-gradient(115deg, #ff7ad9 0%, #7af0ff 22%, #b6ff7a 44%, #ffe27a 66%, #ff7ad9 88%)";

const subscribeReduced = (cb: () => void) => {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

/** Mide el área visible del logo (su archivo trae margen transparente) para poder alinearlo al borde de la tarjeta. Si no se puede medir, se usa un ajuste aproximado. */
function useLogoBox(url: string | null): { box: LogoBounds; w: number; h: number } | null {
  const [state, setState] = React.useState<{ url: string; box: LogoBounds; w: number; h: number } | null>(null);
  React.useEffect(() => {
    if (!url) return;
    let alive = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const k = Math.min(1, 192 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * k));
        const h = Math.max(1, Math.round(img.naturalHeight * k));
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const box = logoBounds(ctx.getImageData(0, 0, w, h).data, w, h);
        if (alive && box) setState({ url, box, w: img.naturalWidth, h: img.naturalHeight });
      } catch {
        // Sin permiso para leer los píxeles (CORS): queda el ajuste aproximado.
      }
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return state && state.url === url ? state : null;
}

export function CollectibleCard({ name, number = "0000", tier, arte, sellos = 0, intro = true, className }: CollectibleCardProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const identity = useBrandIdentity();
  const reduce = React.useSyncExternalStore(subscribeReduced, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const logo = identity.markUrl ?? identity.wordmarkUrl;
  const trimmed = useLogoBox(logo);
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
            {/* La marca de la ONG es lo más grande de la tarjeta y ocupa la esquina que el collage deja libre. Su logo ya incluye el nombre. */}
            <div data-marca="hero" className="flex flex-col items-start" style={trimmed ? undefined : { marginTop: "-8cqw", marginLeft: "-10cqw" }}>
              {logo && trimmed ? (
                // Logo recortado a su parte visible y alineado al margen de la tarjeta, como el resto del texto.
                <div className="relative overflow-hidden" style={{ width: "44cqw", aspectRatio: `${(trimmed.box.r - trimmed.box.l) * trimmed.w} / ${(trimmed.box.b - trimmed.box.t) * trimmed.h}`, filter: LOGO_LIFT }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- isotipo/logotipo de la ONG (URL pública firmada) */}
                  <img
                    src={logo}
                    alt={identity.name}
                    className="absolute max-w-none"
                    style={{ width: `${100 / (trimmed.box.r - trimmed.box.l)}%`, left: `${(-trimmed.box.l / (trimmed.box.r - trimmed.box.l)) * 100}%`, top: `${(-trimmed.box.t / (trimmed.box.b - trimmed.box.t)) * 100}%` }}
                  />
                </div>
              ) : logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- isotipo/logotipo de la ONG (URL pública firmada)
                <img src={logo} alt={identity.name} style={{ width: "54cqw", height: "auto", maxHeight: "46cqw", objectFit: "contain", objectPosition: "left top", filter: LOGO_LIFT }} />
              ) : (
                <span className="font-black uppercase leading-[0.9]" style={{ fontSize: "13cqw", letterSpacing: "-0.02em", color: "#fff", WebkitTextStroke: "0.4cqw rgba(0,0,0,0.6)", paintOrder: "stroke fill", filter: LOGO_LIFT, maxWidth: "52cqw" }}>
                  {identity.name}
                </span>
              )}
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
