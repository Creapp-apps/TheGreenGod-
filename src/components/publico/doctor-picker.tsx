"use client";

import { motion, useReducedMotion } from "motion/react";
import { initials } from "@/lib/medicos/crop";

export type PickerDoctor = {
  id: string;
  full_name: string;
  especialidad: string | null;
  avatar_url: string | null;
  matricula: string | null;
  refeps: string | null;
};

/** Selector de profesionales: tarjetas tipo cápsula que se expanden al pasar el mouse o enfocar. */
export function DoctorPicker({
  doctors,
  value,
  onChange,
  compact = false,
}: {
  doctors: PickerDoctor[];
  value: string;
  onChange: (id: string) => void;
  /** Una sola columna (para paneles angostos). */
  compact?: boolean;
}) {
  const reduce = useReducedMotion();

  if (doctors.length === 0) {
    return (
      <p role="status" className="mt-4 rounded-md border border-pub-line bg-pub-mist p-5 text-pub-ink">
        No hay profesionales disponibles en este momento.
      </p>
    );
  }

  return (
    <div role="radiogroup" aria-labelledby="paso-profesional" className={`mt-5 grid gap-4 ${compact ? "" : "sm:grid-cols-2"}`}>
      {doctors.map((d) => {
        const selected = d.id === value;
        const details = [d.matricula && `Mat. ${d.matricula}`, d.refeps && `REFEPS ${d.refeps}`]
          .filter(Boolean)
          .join(" · ");
        return (
          <motion.button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(d.id)}
            initial="rest"
            animate="rest"
            whileHover="hover"
            whileFocus="hover"
            whileTap={reduce ? undefined : { scale: 0.98 }}
            variants={{
              rest: { y: 0, boxShadow: "0 1px 2px rgba(20,38,30,0.08)" },
              hover: reduce
                ? { y: 0 }
                : { y: -4, boxShadow: "0 14px 30px -12px rgba(31,90,67,0.45)" },
            }}
            transition={{ type: "spring", stiffness: 320, damping: 24 }}
            className={`group flex items-center gap-4 rounded-[2rem] border p-3 pr-6 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700 ${
              selected
                ? "border-pub-green-700 bg-pub-green-100 ring-2 ring-pub-lime"
                : "border-pub-line bg-white hover:border-pub-green-600"
            }`}
          >
            {d.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={d.avatar_url}
                alt=""
                className="size-16 shrink-0 rounded-full object-cover ring-2 ring-pub-line transition group-hover:ring-pub-lime"
              />
            ) : (
              <span
                aria-hidden
                className="flex size-16 shrink-0 items-center justify-center rounded-full bg-pub-green-700 font-pub-serif text-lg font-semibold text-pub-on-night"
              >
                {initials(d.full_name)}
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate font-pub-serif text-lg font-semibold text-pub-ink">
                {d.full_name}
              </span>
              {d.especialidad && (
                <span className="block truncate text-sm text-pub-muted">{d.especialidad}</span>
              )}
              {details && (
                <motion.span
                  variants={{
                    rest: { height: 0, opacity: 0 },
                    hover: { height: "auto", opacity: 1 },
                  }}
                  transition={{ duration: reduce ? 0 : 0.2 }}
                  className="block overflow-hidden text-xs font-medium text-pub-green-700"
                >
                  <span className="block pt-1">{details}</span>
                </motion.span>
              )}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
