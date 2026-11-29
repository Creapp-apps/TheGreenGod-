import Link from "next/link";
import { Faq } from "@/components/publico/faq";
import { LeadForm } from "@/components/publico/lead-form";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700";
const btnPrimary = `inline-flex min-h-11 items-center rounded-md bg-pub-green-700 px-6 text-base font-semibold text-white hover:bg-pub-green-800 ${focus}`;
const btnSecondary = `inline-flex min-h-11 items-center rounded-md border border-pub-green-700 px-6 text-base font-semibold text-pub-green-700 hover:bg-pub-mist ${focus}`;
const wrap = "mx-auto max-w-6xl px-4 sm:px-6";
const h2 = "font-pub-serif text-3xl font-semibold leading-tight text-pub-ink";

const STEPS = [
  {
    t: "Completás tus datos",
    d: "Cargás online tus datos personales y los de tu situación. Podés hacerlo desde el celular.",
  },
  {
    t: "Reservás tu consulta médica",
    d: "Elegís día y horario con un profesional inscripto en el REFEPS, que evalúa tu caso.",
  },
  {
    t: "Gestionamos la solicitud",
    d: "Con la indicación médica, te acompañamos en la solicitud ante el REPROCANN del Ministerio de Salud.",
  },
  {
    t: "Esperás la resolución",
    d: "El Ministerio resuelve en su propio plazo. Te avisamos cuando haya novedades.",
  },
];

const ALCANCE = [
  { t: "Cultivo", d: "Hasta 9 plantas, según lo autorizado." },
  { t: "Aceites", d: "Elaboración para uso medicinal propio." },
  { t: "Traslado", d: "Constancia para circular con tu medicación." },
  { t: "Vigencia", d: "La autorización dura 3 años." },
];

export default function LandingPage() {
  return (
    <>
      <section className="border-b border-pub-line bg-pub-mist">
        <div className={`${wrap} grid gap-10 py-14 md:grid-cols-[1.4fr_1fr] md:py-20`}>
          <div>
            <p className="mb-4 text-sm font-medium text-pub-green-700">
              Registro REPROCANN, Ley 27.350
            </p>
            <h1 className="font-pub-serif text-4xl font-semibold leading-[1.1] text-pub-ink sm:text-5xl">
              Tramitá tu REPROCANN con nosotros
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-pub-muted">
              Te acompañamos en todo el trámite, con atención médica de profesionales matriculados
              y el cuidado que merecen tus datos de salud.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/tramitar-reprocann" className={btnPrimary}>
                Iniciar mi trámite
              </Link>
              <Link href="/turnos" className={btnSecondary}>
                Reservar un turno
              </Link>
            </div>
          </div>

          <aside
            aria-label="Qué cubre la autorización"
            className="self-start rounded-md border border-pub-line bg-white p-6"
          >
            <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">
              Qué permite la autorización
            </h2>
            <dl className="mt-4 divide-y divide-pub-line">
              {ALCANCE.map((a) => (
                <div key={a.t} className="py-3">
                  <dt className="font-semibold text-pub-green-800">{a.t}</dt>
                  <dd className="text-sm text-pub-muted">{a.d}</dd>
                </div>
              ))}
            </dl>
          </aside>
        </div>
      </section>

      <section className={`${wrap} py-16`} aria-labelledby="como-funciona">
        <h2 id="como-funciona" className={h2}>
          Cómo funciona
        </h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.t} className="border-t-2 border-pub-green-700 pt-4">
              <span className="font-pub-serif text-2xl font-semibold text-pub-green-700">
                {i + 1}
              </span>
              <h3 className="mt-1 font-semibold text-pub-ink">{s.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-pub-muted">{s.d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/tramitar-reprocann" className={btnPrimary}>
            Empezar ahora
          </Link>
          <Link href="/turnos" className={btnSecondary}>
            Ver turnos disponibles
          </Link>
        </div>
      </section>

      <section className="border-y border-pub-line bg-pub-mist py-16" aria-labelledby="por-que">
        <div className={`${wrap} grid gap-8 md:grid-cols-3`}>
          <h2 id="por-que" className={`${h2} md:col-span-3`}>
            Por qué hacerlo con el club
          </h2>
          {[
            ["Médicos inscriptos en el REFEPS", "Te atiende un profesional de la salud con matrícula verificable."],
            ["Acompañamiento", "Te guiamos en cada paso y respondemos tus dudas del trámite."],
            ["Confidencialidad", "Tus datos de salud se tratan con reserva, conforme a la Ley 25.326."],
          ].map(([t, d]) => (
            <div key={t}>
              <h3 className="font-semibold text-pub-green-800">{t}</h3>
              <p className="mt-2 leading-relaxed text-pub-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className={`${wrap} py-16`} aria-labelledby="faq">
        <h2 id="faq" className={`${h2} mb-6`}>
          Preguntas frecuentes
        </h2>
        <div className="max-w-3xl">
          <Faq />
        </div>
      </section>

      <section id="contacto" className="scroll-mt-4 bg-pub-mist py-16" aria-labelledby="contacto-t">
        <div className={`${wrap} grid gap-10 md:grid-cols-[1fr_1.2fr]`}>
          <div>
            <h2 id="contacto-t" className={h2}>
              ¿Preferís que te contactemos?
            </h2>
            <p className="mt-4 max-w-md leading-relaxed text-pub-muted">
              Dejanos tus datos y una consulta, y te escribimos o te llamamos para orientarte. No
              te compromete a nada.
            </p>
          </div>
          <div className="relative rounded-md border border-pub-line bg-white p-6">
            <LeadForm />
          </div>
        </div>
      </section>
    </>
  );
}
