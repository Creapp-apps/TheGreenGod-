import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  FileSignature,
  HeartHandshake,
  Lock,
  ShieldCheck,
  Stethoscope,
  UserRoundCheck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Reveal } from "@/components/publico/motion/reveal";
import { Faq } from "@/components/publico/faq";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const h2 = "font-pub-serif text-3xl font-semibold leading-tight text-pub-on-night sm:text-4xl";
const card =
  "rounded-2xl border border-pub-line-dark bg-gradient-to-br from-pub-night-2 to-pub-night p-6 shadow-lg shadow-black/20";

function SectionHead({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-wide text-pub-lime">{eyebrow}</p>
      <h2 className={`mt-2 ${h2}`}>{title}</h2>
      {lead && <p className="mt-4 text-lg leading-relaxed text-pub-on-night-dim">{lead}</p>}
    </div>
  );
}

// Sellos de confianza bajo el título del hero.
const SEALS: { icon: LucideIcon; t: string }[] = [
  { icon: BadgeCheck, t: "ONG constituida e inscripta en el REPROCANN" },
  { icon: Stethoscope, t: "Médicos del REFEPS" },
  { icon: Lock, t: "Datos protegidos (Ley 25.326)" },
];

export function TrustSeals() {
  return (
    <ul className="mt-8 space-y-3 max-md:mx-auto max-md:w-fit">
      {SEALS.map((s) => (
        <li key={s.t} className="flex items-center gap-3 text-pub-on-night">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-pub-line-dark bg-pub-night-2 text-pub-lime">
            <s.icon className="size-4" aria-hidden="true" />
          </span>
          <span className="text-left text-sm font-medium">{s.t}</span>
        </li>
      ))}
    </ul>
  );
}

const BENEFITS: { icon: LucideIcon; t: string; d: string }[] = [
  {
    icon: HeartHandshake,
    t: "Acompañamiento de punta a punta",
    d: "No te dejamos solo con el trámite: te guiamos desde que te asociás hasta que tu autorización queda cargada.",
  },
  {
    icon: ShieldCheck,
    t: "Respaldo legal real",
    d: "Somos una ONG constituida, inscripta en el REPROCANN, y trabajamos dentro del marco de la Ley 27.350.",
  },
  {
    icon: Stethoscope,
    t: "Médicos habilitados",
    d: "Tu consulta es con profesionales inscriptos en el REFEPS, con matrícula verificable.",
  },
  {
    icon: ClipboardCheck,
    t: "Gestionamos tu trámite",
    d: "Cargamos tus datos y tu solicitud ante el REPROCANN para evitar errores que demoran.",
  },
  {
    icon: BookOpen,
    t: "Guías gratuitas y claras",
    d: "Tutoriales paso a paso sobre Mi Argentina, el alta en REPROCANN y la ley, siempre disponibles.",
  },
  {
    icon: Lock,
    t: "Tus datos, con reserva",
    d: "Tu información personal y de salud se trata con confidencialidad y solo con tu consentimiento.",
  },
];

export function Benefits() {
  return (
    <section className="bg-pub-night-2 py-16 md:py-20" aria-labelledby="beneficios">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <div id="beneficios">
            <SectionHead
              eyebrow="Por qué The Green God"
              title="Asociarte a un club que te cuida"
              lead="Un trámite que parece complicado se vuelve simple cuando alguien lo hace con vos."
            />
          </div>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map((b) => (
              <li key={b.t} className={`${card} text-center transition duration-300 hover:-translate-y-1 hover:border-pub-lime/60`}>
                <span className="mx-auto flex size-12 items-center justify-center rounded-xl border border-pub-line-dark bg-pub-night text-pub-lime">
                  <b.icon className="size-6" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-pub-on-night">{b.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-pub-on-night-dim">{b.d}</p>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

const PATHS = [
  {
    icon: BadgeCheck,
    t: "Ya tengo REPROCANN activo",
    tag: "Alta directa",
    steps: [
      "Completás el formulario con tus datos y los de tu REPROCANN.",
      "Revisás y firmás a mano, en pantalla, tu declaración jurada.",
      "Recibís la confirmación y nuestro equipo te contacta para el siguiente paso.",
    ],
    cta: { label: "Quiero asociarme", href: "#empezar" },
  },
  {
    icon: CalendarCheck,
    t: "Todavía no tengo REPROCANN",
    tag: "Con turno médico",
    steps: [
      "Reservás un turno con un médico del REFEPS, online y sin salir de la página.",
      "Nuestro equipo te contacta, confirma el turno y coordina el pago.",
      "Te acompañamos en el alta y la vinculación hasta que quedes autorizado.",
    ],
    cta: { label: "Reservar mi turno", href: "/turnos" },
  },
];

export function Paths() {
  return (
    <section className="bg-pub-night py-16 md:py-20" aria-labelledby="caminos">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <Reveal>
          <div id="caminos">
            <SectionHead eyebrow="Tu camino" title="Dos caminos, un mismo destino" lead="Elegí el que corresponde a tu situación." />
          </div>
          <div className="mt-10 grid gap-6 md:grid-cols-2">
            {PATHS.map((p) => (
              <div key={p.t} className={`${card} flex flex-col`}>
                <div className="flex flex-col items-center gap-3 text-center">
                  <span className="flex size-12 items-center justify-center rounded-full border border-pub-line-dark bg-pub-night text-pub-lime">
                    <p.icon className="size-6" aria-hidden="true" />
                  </span>
                  <span className="rounded-full border border-pub-lime/40 bg-pub-lime/10 px-3 py-0.5 text-xs font-semibold uppercase tracking-wide text-pub-lime">
                    {p.tag}
                  </span>
                  <h3 className="text-xl font-semibold text-pub-on-night">{p.t}</h3>
                </div>
                <ol className="mt-5 flex-1 space-y-3">
                  {p.steps.map((s, i) => (
                    <li key={s} className="flex gap-3 text-sm leading-relaxed text-pub-on-night-dim">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-pub-lime text-xs font-bold text-pub-night">
                        {i + 1}
                      </span>
                      <span className="pt-0.5">{s}</span>
                    </li>
                  ))}
                </ol>
                <Link
                  href={p.cta.href}
                  className={`mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-pub-line-dark px-5 text-sm font-semibold text-pub-on-night transition hover:border-pub-lime hover:text-pub-lime ${focus}`}
                >
                  {p.cta.label} <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const NEEDS: { icon: LucideIcon; t: string; d: string }[] = [
  { icon: UserRoundCheck, t: "Tus datos personales", d: "Nombre, DNI, fecha de nacimiento, teléfono y correo." },
  { icon: BadgeCheck, t: "Datos de tu REPROCANN", d: "Código de vinculación y número de trámite." },
  { icon: ClipboardCheck, t: "Tu domicilio y tratamiento", d: "Domicilio, médico tratante, matrícula y diagnóstico." },
  { icon: FileSignature, t: "Tu firma", d: "Firmás con el dedo o el mouse, en la pantalla." },
];

export function Needs() {
  return (
    <section className="bg-pub-night-2 py-16 md:py-20" aria-labelledby="necesitas">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <Reveal>
          <div id="necesitas">
            <SectionHead
              eyebrow="Antes de empezar"
              title="Qué necesitás tener a mano"
              lead="Si ya tenés tu REPROCANN, tenés todo para asociarte en pocos minutos."
            />
          </div>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {NEEDS.map((n) => (
              <li key={n.t} className={`${card} text-center`}>
                <span className="mx-auto flex size-11 items-center justify-center rounded-xl border border-pub-line-dark bg-pub-night text-pub-lime">
                  <n.icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-semibold text-pub-on-night">{n.t}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-pub-on-night-dim">{n.d}</p>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-center text-sm text-pub-on-night-dim">
            ¿Todavía no tenés tu cuenta de Mi Argentina o tu código de vinculación?{" "}
            <Link href="/guias" className={`font-semibold text-pub-lime underline underline-offset-4 ${focus}`}>
              Mirá nuestras guías paso a paso
            </Link>
            .
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export function AsociarmeFaq() {
  return (
    <section className="bg-pub-night py-16 md:py-20" aria-labelledby="dudas">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <Reveal>
          <div id="dudas">
            <SectionHead eyebrow="Dudas" title="Preguntas frecuentes" />
          </div>
          <div className="mt-8">
            <Faq />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="bg-pub-night-2 py-16 md:py-20" aria-labelledby="cta-final">
      <div className="mx-auto max-w-2xl px-4 text-center sm:px-6">
        <Reveal>
          <h2 id="cta-final" className={h2}>
            Empezá hoy, te acompañamos
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-pub-on-night-dim">
            Son unos minutos. Si algo no te cierra, nuestro equipo y el chat están para ayudarte.
          </p>
          <Link
            href="#empezar"
            className={`mt-8 inline-flex min-h-12 items-center justify-center rounded-md bg-pub-lime px-8 text-base font-semibold text-pub-night hover:brightness-95 ${focus}`}
          >
            Quiero asociarme
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
