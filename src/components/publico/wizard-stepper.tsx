import Link from "next/link";
import type { WizardStep } from "@/lib/publico/wizard";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700";
const btn = `inline-flex min-h-11 items-center rounded-md max-md:min-h-[51px] max-md:rounded-full max-md:px-6 border border-pub-green-700 px-5 text-base font-semibold text-pub-green-700 hover:bg-pub-mist ${focus}`;

export function WizardStepper({ steps }: { steps: WizardStep[] }) {
  return (
    <ol className="relative">
      {steps.map((s, i) => {
        const external = s.cta?.href.startsWith("http");
        return (
          <li key={s.id} className="relative flex gap-4 pb-10 last:pb-0 sm:gap-6">
            {i < steps.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute top-11 bottom-0 left-5 w-px bg-pub-line"
              />
            )}
            <span
              aria-hidden="true"
              className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full bg-pub-green-700 font-pub-serif text-lg font-semibold text-white"
            >
              {i + 1}
            </span>
            <div className="max-w-2xl pt-1">
              <h3 className="font-pub-serif text-xl font-semibold text-pub-ink">
                <span className="sr-only">Paso {i + 1}: </span>
                {s.titulo}
              </h3>
              <p className="mt-2 leading-relaxed text-pub-muted">{s.cuerpo}</p>
              {s.cta &&
                (external ? (
                  <a
                    href={s.cta.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${btn} mt-4`}
                  >
                    {s.cta.label}
                    <span className="sr-only"> (se abre en una pestaña nueva)</span>
                  </a>
                ) : (
                  <Link href={s.cta.href} className={`${btn} mt-4`}>
                    {s.cta.label}
                  </Link>
                ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
