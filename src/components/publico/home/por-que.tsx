import { Reveal } from "@/components/publico/motion/reveal";

const RAZONES = [
  ["Médicos del REFEPS", "Te atiende un profesional de la salud con matrícula verificable."],
  ["Acompañamiento", "Te guiamos en cada paso y respondemos tus dudas del trámite."],
  ["Confidencialidad", "Tus datos de salud se tratan con reserva, conforme a la Ley 25.326."],
];

export function PorQue() {
  return (
    <section
      id="el-club"
      className="scroll-mt-20 border-y border-pub-line bg-pub-mist py-16"
      aria-labelledby="por-que-t"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <h2
            id="por-que-t"
            className="font-pub-serif text-3xl font-semibold leading-tight text-pub-ink sm:text-4xl"
          >
            Por qué sumarte al club
          </h2>
          <div className="mt-8 grid gap-8 md:grid-cols-3">
            {RAZONES.map(([t, d]) => (
              <div key={t}>
                <h3 className="font-semibold text-pub-green-800">{t}</h3>
                <p className="mt-2 leading-relaxed text-pub-muted">{d}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
