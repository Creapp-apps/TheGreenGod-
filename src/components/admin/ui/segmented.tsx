"use client";

import { useId, useOptimistic, startTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LayoutGroup, MotionConfig, motion, type Transition } from "motion/react";
import { cn } from "@/lib/utils";

// Misma pastilla verde deslizante que las pestañas de la Bandeja: resorte crítico-amortiguado
// (se asienta en ~250 ms, sin rebote) y respeta "reducir movimiento".
const PILL_SPRING: Transition = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 };

export type SegmentOption = { value: string; label: string };

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: SegmentOption[];
  "aria-label": string;
  /** "chips": filtros sueltos. "toggle": pista con fondo que ocupa todo el ancho (formularios). */
  variant?: "chips" | "toggle";
  className?: string;
};

export function Segmented({ value, onChange, options, "aria-label": ariaLabel, variant = "chips", className }: Props) {
  const id = useId();
  const toggle = variant === "toggle";
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id={id}>
        <div
          role="group"
          aria-label={ariaLabel}
          className={cn(toggle ? "grid auto-cols-fr grid-flow-col gap-1 rounded-md bg-neutral-100 p-1" : "flex flex-wrap gap-1",
            // Celular: pista redonda a todo el ancho con la pestaña activa en blanco (tabs del kit).
            "max-md:grid max-md:w-full max-md:auto-cols-fr max-md:grid-flow-col max-md:gap-0 max-md:rounded-full max-md:border max-md:border-pub-line max-md:bg-pub-mist max-md:p-0.5", className)}
        >
          {options.map((o) => {
            const active = o.value === value;
            return (
              <motion.button
                key={o.value}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(o.value)}
                whileTap={{ scale: 0.96 }}
                className={cn(
                  "relative rounded-md px-3 py-1.5 text-sm max-md:h-10 max-md:rounded-full max-md:text-base max-md:font-semibold transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600",
                  active ? "font-medium text-white max-md:text-m-primary" : "text-neutral-600 hover:bg-neutral-100 max-md:text-m-subtle max-md:hover:bg-transparent",
                  toggle && !active && "hover:bg-white/60",
                )}
              >
                {active ? (
                  <motion.span layoutId="pill" aria-hidden="true" className="absolute inset-0 rounded-md bg-neutral-900 shadow-sm max-md:rounded-full max-md:bg-white" transition={PILL_SPRING} />
                ) : null}
                <span className="relative">{o.label}</span>
              </motion.button>
            );
          })}
        </div>
      </LayoutGroup>
    </MotionConfig>
  );
}

/** Segmentos ligados a un parámetro de la URL: cambia al instante y actualiza la página sin saltar. */
export function UrlSegmented({ param, options, "aria-label": ariaLabel }: { param: string; options: SegmentOption[]; "aria-label": string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const current = sp.get(param) ?? "";
  const [active, setActive] = useOptimistic(current);

  function select(v: string) {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(param, v);
    else p.delete(param);
    const qs = p.toString();
    startTransition(() => {
      setActive(v);
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  return <Segmented value={active} onChange={select} options={options} aria-label={ariaLabel} />;
}
