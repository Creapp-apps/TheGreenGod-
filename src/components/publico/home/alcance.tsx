import { Reveal } from "@/components/publico/motion/reveal";

const ALCANCE = [
  { t: "Cultivo", d: "Hasta 9 plantas, según lo autorizado." },
  { t: "Aceites", d: "Elaboración para uso medicinal propio." },
  { t: "Traslado", d: "Constancia para circular con tu medicación." },
  { t: "Vigencia", d: "La autorización dura 3 años." },
];

export function Alcance() {
  return (
    <section className="bg-pub-night-2 py-16" aria-labelledby="alcance-t">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <h2
            id="alcance-t"
            className="font-pub-serif text-3xl font-semibold leading-tight text-pub-on-night max-sm:text-center sm:text-4xl"
          >
            Qué permite la autorización
          </h2>
          <dl className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {ALCANCE.map((a) => (
              <div key={a.t} className="border-t-2 border-pub-lime/60 pt-4 max-sm:text-center">
                <dt className="font-semibold text-pub-lime">{a.t}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-pub-on-night-dim">{a.d}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}
