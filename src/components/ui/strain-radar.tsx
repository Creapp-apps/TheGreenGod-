"use client";

import { useRef } from "react";
import { PROFILE_AXES, type StrainProfile } from "@/lib/catalogo/strain";

// Más ancho que alto: las etiquetas laterales ("Energizante", "Relajante") necesitan margen.
const W = 400;
const H = 280;
const CX = W / 2;
const CY = H / 2;
const R = 88;
const MAX = 10;
const N = PROFILE_AXES.length;

const angle = (i: number) => (-90 + (360 / N) * i) * (Math.PI / 180);
const pt = (i: number, v: number, r = R) => {
  const k = (v / MAX) * r;
  return [CX + Math.cos(angle(i)) * k, CY + Math.sin(angle(i)) * k] as const;
};
const ring = (v: number) => PROFILE_AXES.map((_, i) => pt(i, v).join(",")).join(" ");

type Tone = "light" | "dark";

/**
 * Radar de perfil sensorial. Con `onChange` se calibra arrastrando cada vértice (o con flechas del teclado);
 * sin `onChange` es de solo lectura (sitio público).
 */
export function StrainRadar({
  value,
  onChange,
  tone = "light",
  className,
}: {
  value: StrainProfile;
  onChange?: (v: StrainProfile) => void;
  tone?: Tone;
  className?: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const dark = tone === "dark";
  const grid = dark ? "rgba(255,255,255,.14)" : "#d4d4d4";
  const text = dark ? "#e8efe6" : "#525252";
  const accent = dark ? "#c6f36a" : "#14532d";

  function setFromPointer(i: number, e: React.PointerEvent) {
    const box = ref.current!.getBoundingClientRect();
    const scale = W / box.width;
    const x = (e.clientX - box.left) * scale - CX;
    const y = (e.clientY - box.top) * scale - CY;
    const proj = x * Math.cos(angle(i)) + y * Math.sin(angle(i));
    const v = Math.max(0, Math.min(MAX, Math.round((proj / R) * MAX)));
    const key = PROFILE_AXES[i].key;
    if (v !== value[key]) onChange?.({ ...value, [key]: v });
  }

  function onKey(i: number, e: React.KeyboardEvent) {
    const key = PROFILE_AXES[i].key;
    const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    onChange?.({ ...value, [key]: Math.max(0, Math.min(MAX, value[key] + d)) });
  }

  const shape = PROFILE_AXES.map((a, i) => pt(i, value[a.key]).join(",")).join(" ");

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      role="img"
      aria-label={`Perfil: ${PROFILE_AXES.map((a) => `${a.label} ${value[a.key]} de ${MAX}`).join(", ")}`}
      style={{ touchAction: onChange ? "none" : undefined }}
    >
      {[2, 4, 6, 8, 10].map((v) => (
        <polygon key={v} points={ring(v)} fill="none" stroke={grid} strokeWidth={1} />
      ))}
      {PROFILE_AXES.map((a, i) => {
        const [x, y] = pt(i, MAX);
        return <line key={a.key} x1={CX} y1={CY} x2={x} y2={y} stroke={grid} strokeWidth={1} />;
      })}
      <polygon
        points={shape}
        fill={accent}
        fillOpacity={0.22}
        stroke={accent}
        strokeWidth={2}
        strokeLinejoin="round"
        style={{ transition: "all .25s cubic-bezier(.22,1,.36,1)" }}
      />
      {PROFILE_AXES.map((a, i) => {
        const [x, y] = pt(i, value[a.key]);
        const [lx, ly] = pt(i, MAX, R + 26);
        const anchor = Math.abs(lx - CX) < 6 ? "middle" : lx > CX ? "start" : "end";
        return (
          <g key={a.key}>
            <text x={lx} y={ly - 2} textAnchor={anchor} fontSize={11} fontWeight={600} fill={text}>
              {a.label}
            </text>
            <text x={lx} y={ly + 11} textAnchor={anchor} fontSize={10} fill={text} opacity={0.65}>
              {value[a.key]}/{MAX}
            </text>
            {onChange ? (
              <circle
                cx={x}
                cy={y}
                r={7}
                fill="#fff"
                stroke={accent}
                strokeWidth={2.5}
                tabIndex={0}
                role="slider"
                aria-label={a.label}
                aria-valuemin={0}
                aria-valuemax={MAX}
                aria-valuenow={value[a.key]}
                className="cursor-grab outline-none focus-visible:stroke-[4] active:cursor-grabbing"
                onKeyDown={(e) => onKey(i, e)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setFromPointer(i, e);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) setFromPointer(i, e);
                }}
              />
            ) : (
              <circle cx={x} cy={y} r={3.5} fill={accent} />
            )}
          </g>
        );
      })}
    </svg>
  );
}
