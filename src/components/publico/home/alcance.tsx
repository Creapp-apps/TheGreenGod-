import { Reveal } from "@/components/publico/motion/reveal";

const ALCANCE = [
  { t: "Cultivo", d: "Hasta 9 plantas, según lo autorizado." },
  { t: "Aceites", d: "Elaboración para uso medicinal propio." },
  { t: "Traslado", d: "Constancia para circular con tu medicación." },
  { t: "Vigencia", d: "La autorización dura 3 años." },
];

export function Alcance() {
  return (
    <section className="bg-pub-paper py-16" aria-labelledby="alcance-t">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal>
          <h2
            id="alcance-t"
            className="font-pub-serif text-3xl font-semibold leading-tight text-pub-ink sm:text-4xl"
          >
            Qué permite la autorización
          </h2>
          <dl className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {ALCANCE.map((a) => (
              <div key={a.t} className="border-t-2 border-pub-green-700 pt-4">
                <dt className="font-semibold text-pub-green-800">{a.t}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-pub-muted">{a.d}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}
