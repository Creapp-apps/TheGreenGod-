"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { BadgeCheck, GraduationCap } from "lucide-react";
import { getPublicDoctorProfile } from "@/app/(public)/actions";
import type { PublicDoctorProfile } from "@/lib/clinica/public-profile";
import { initials } from "@/lib/medicos/crop";

export function DoctorAvatar({ url, name, className = "size-12" }: { url: string | null; name: string; className?: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className={`${className} shrink-0 rounded-full object-cover ring-2 ring-pub-lime/60`} />
  ) : (
    <span aria-hidden className={`${className} grid shrink-0 place-items-center rounded-full bg-pub-lime/15 font-pub-serif font-semibold text-pub-lime ring-2 ring-pub-lime/30`}>
      {initials(name)}
    </span>
  );
}

const Row = ({ label, value }: { label: string; value: string | null }) =>
  value ? (
    <div className="border-t border-pub-line-dark py-2 first:border-t-0">
      <p className="text-xs text-pub-on-night-dim">{label}</p>
      <p className="text-sm font-bold text-pub-on-night">{value}</p>
    </div>
  ) : null;

const EASE = [0.22, 1, 0.36, 1] as const;

/** Carga sutil: anillo giratorio fino en lima + barras tenues que respiran, con el mismo lenguaje visual de las tarjetas. */
function ProfileLoading({ reduce }: { reduce: boolean | null }) {
  return (
    <motion.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ duration: 0.4, ease: EASE }}
      className="flex items-center gap-4 rounded-xl border border-pub-line-dark bg-pub-night-2 p-4"
    >
      <span className="relative grid size-10 shrink-0 place-items-center" aria-hidden="true">
        <span className="absolute inset-0 rounded-full border-2 border-pub-lime/15" />
        <motion.span
          className="absolute inset-0 rounded-full border-2 border-transparent border-t-pub-lime"
          animate={reduce ? undefined : { rotate: 360 }}
          transition={{ duration: 1.1, ease: "linear", repeat: Infinity }}
        />
        <motion.span
          className="size-2 rounded-full bg-pub-lime"
          animate={reduce ? undefined : { scale: [1, 1.5, 1], opacity: [0.6, 1, 0.6] }}
          transition={{ duration: 1.6, ease: "easeInOut", repeat: Infinity }}
        />
      </span>
      <span className="min-w-0 flex-1 space-y-2" aria-hidden="true">
        {["w-2/3", "w-1/2"].map((w, i) => (
          <motion.span
            key={w}
            className={`block h-2.5 rounded-full bg-pub-on-night/15 ${w}`}
            animate={reduce ? undefined : { opacity: [0.35, 0.8, 0.35] }}
            transition={{ duration: 1.8, ease: "easeInOut", repeat: Infinity, delay: i * 0.25 }}
          />
        ))}
      </span>
      <span className="sr-only">Cargando información del profesional…</span>
    </motion.div>
  );
}

/** Información profesional pública (formación y registros) del profesional elegido; sin datos sensibles. */
export function DoctorProfileCard({ doctorId }: { doctorId: string }) {
  const [state, setState] = useState<{ id: string; profile: PublicDoctorProfile | null } | "error" | null>(null);

  useEffect(() => {
    let alive = true;
    getPublicDoctorProfile(doctorId)
      .then((p) => alive && setState({ id: doctorId, profile: p }))
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
    };
  }, [doctorId]);

  const reduce = useReducedMotion();
  const ready = state && state !== "error" && state.id === doctorId;
  const p = ready ? state.profile : null;
  const loading = !ready && state !== "error";

  return (
    <AnimatePresence mode="wait">
      {loading ? (
        <ProfileLoading key="loading" reduce={reduce} />
      ) : !p ? (
        <motion.p key="error" role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-sm text-pub-on-night-dim">
          No pudimos cargar la información del profesional.
        </motion.p>
      ) : (
        <ProfileSections key="ready" p={p} reduce={reduce} />
      )}
    </AnimatePresence>
  );
}

function ProfileSections({ p, reduce }: { p: PublicDoctorProfile; reduce: boolean | null }) {
  const list: Variants = { hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.14, delayChildren: 0.05 } } };
  const item: Variants = {
    hidden: { opacity: 0, x: reduce ? 0 : 36 },
    show: { opacity: 1, x: 0, transition: { duration: reduce ? 0.12 : 0.65, ease: EASE } },
  };

  const formacion = [p.degree_title, p.university, p.graduation_year ? `Egreso ${p.graduation_year}` : null].filter(Boolean).join(" · ");
  const matricula = [p.matricula, p.matricula_jurisdiction].filter(Boolean).join(" · ");
  return (
    <motion.div variants={list} initial="hidden" animate="show" className="space-y-3 text-left">
      {(matricula || p.refeps || p.reprocann_prescriber) && (
        <motion.div variants={item} className="rounded-xl border border-pub-line-dark bg-pub-night-2 p-4">
          <p className="mb-1 flex items-center gap-2 text-sm font-bold text-pub-lime">
            <BadgeCheck className="size-4" aria-hidden="true" /> Registros profesionales
          </p>
          <Row label="Matrícula" value={matricula || null} />
          <Row label="REFEPS" value={p.refeps} />
          <Row label="Prescriptor REPROCANN" value={p.reprocann_prescriber} />
        </motion.div>
      )}
      {(formacion || p.credentials.length > 0) && (
        <motion.div variants={item} className="rounded-xl border border-pub-line-dark bg-pub-night-2 p-4">
          <p className="mb-1 flex items-center gap-2 text-sm font-bold text-pub-lime">
            <GraduationCap className="size-4" aria-hidden="true" /> Formación académica
          </p>
          <Row label="Título" value={formacion || null} />
          {p.credentials.map((c, i) => (
            <Row key={i} label="Título o certificación" value={[c.title, c.institution, c.year].filter(Boolean).join(" · ")} />
          ))}
        </motion.div>
      )}
      {p.bio && (
        <motion.div variants={item} className="rounded-xl border border-pub-line-dark bg-pub-night-2 p-4">
          <p className="mb-1 text-sm font-bold text-pub-lime">Presentación</p>
          <p className="whitespace-pre-line text-sm leading-relaxed text-pub-on-night-dim">{p.bio}</p>
        </motion.div>
      )}
    </motion.div>
  );
}
