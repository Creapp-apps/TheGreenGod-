import Link from "next/link";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const pathBtn =
  `flex items-center justify-between gap-4 rounded-xl border border-pub-line-dark px-5 py-4 text-left text-base font-semibold text-pub-on-night transition hover:border-pub-lime ${focus}`;

export function Hero() {
  return (
    <section className="bg-pub-night">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1.4fr_1fr] md:py-24">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-pub-lime">
            Club social de cultivo · ONG · Ley 27.350
          </p>
          <h1 className="mt-4 font-pub-serif text-4xl font-semibold leading-[1.05] text-pub-on-night sm:text-6xl">
            Bienvenido a <span className="text-pub-lime">The Green God</span>, tu ONG más cerca.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-pub-on-night-dim">
            El club que te abre la puerta al cannabis medicinal, con respaldo legal y médico real.
            Te sumás, te cuidamos y te acompañamos en cada paso.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/asociarme"
              className={`inline-flex min-h-12 items-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 ${focus}`}
            >
              Quiero asociarme
            </Link>
            <Link
              href="/#como-funciona"
              className={`inline-flex min-h-12 items-center rounded-md border border-pub-line-dark px-6 text-base font-semibold text-pub-on-night hover:bg-pub-night-2 ${focus}`}
            >
              Más información
            </Link>
          </div>
        </div>

        <aside
          aria-label="Empezá tu asociación"
          className="self-start rounded-2xl border border-pub-line-dark bg-pub-night-2/50 p-6"
        >
          <h2 className="text-base font-semibold text-pub-on-night">Empezá tu asociación</h2>
          <p className="mt-1 text-sm text-pub-on-night-dim">¿Tenés REPROCANN activo?</p>
          <div className="mt-4 space-y-3">
            <Link href="/asociarme?reprocann=si" className={pathBtn}>
              <span>Sí, ya lo tengo</span>
              <span aria-hidden="true">→</span>
            </Link>
            <Link href="/turnos" className={pathBtn}>
              <span>No, todavía no</span>
              <span aria-hidden="true">→</span>
            </Link>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-pub-on-night-dim">
            Te llevamos al paso correcto: alta directa o turno con un médico del REFEPS.
          </p>
        </aside>
      </div>
    </section>
  );
}
