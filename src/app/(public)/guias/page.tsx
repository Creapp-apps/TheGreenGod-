import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Clock, FileCheck2, Scale, UserCheck } from "lucide-react";
import { GUIAS } from "@/lib/publico/guias";

export const metadata: Metadata = {
  title: "Guías",
  description:
    "Guías claras y paso a paso: crear tu cuenta en Mi Argentina, tramitar el REPROCANN y entender la Ley 27.350.",
};

const ICON = { "mi-argentina": UserCheck, reprocann: FileCheck2, "ley-27350": Scale } as const;

export default function GuiasPage() {
  return (
    <>
      <section className="bg-pub-night">
        <div className="mx-auto max-w-3xl px-4 pb-10 pt-28 text-center sm:px-6 md:pb-14 md:pt-32">
          <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-pub-lime">
            <BookOpen className="size-4" aria-hidden="true" /> Guías
          </p>
          <h1 className="mt-3 font-pub-serif text-4xl font-semibold leading-[1.05] text-pub-on-night sm:text-5xl">
            Todo lo que necesitás saber, paso a paso
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-pub-on-night-dim">
            Tres guías claras y directas para que hagas tu trámite sin dudas. Seguilas en orden o andá directo a la que necesites.
          </p>
        </div>
      </section>
      <section className="bg-pub-night pb-20" aria-label="Listado de guías">
        <ul className="mx-auto grid max-w-5xl gap-5 px-4 sm:px-6 md:grid-cols-3">
          {GUIAS.map((g) => {
            const Icon = ICON[g.slug];
            return (
              <li key={g.slug}>
                <Link
                  href={`/guias/${g.slug}`}
                  className="group flex h-full flex-col items-center rounded-2xl border border-pub-line-dark bg-gradient-to-br from-pub-night-2 to-pub-night p-6 text-center shadow-lg shadow-black/20 transition hover:-translate-y-1 hover:border-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
                >
                  <span className="flex size-14 items-center justify-center rounded-xl border border-pub-line-dark bg-pub-night text-pub-lime">
                    <Icon className="size-7" aria-hidden="true" />
                  </span>
                  <p className="mt-5 text-xs font-semibold uppercase tracking-wide text-pub-lime">
                    Guía {g.n} · {g.kind}
                  </p>
                  <h2 className="mt-2 text-xl font-semibold leading-snug text-pub-on-night">{g.title}</h2>
                  <p className="mt-2 flex-1 text-sm leading-relaxed text-pub-on-night-dim">{g.short}</p>
                  <p className="mt-5 inline-flex items-center gap-1.5 text-sm text-pub-on-night-dim">
                    <Clock className="size-4" aria-hidden="true" /> {g.minutes} min
                  </p>
                  <span className="mt-3 text-sm font-semibold text-pub-lime group-hover:underline">Leer guía →</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
