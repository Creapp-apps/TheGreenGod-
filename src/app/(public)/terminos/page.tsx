import type { Metadata } from "next";
import Link from "next/link";
import { getBranding } from "@/lib/brand/branding";
import { metaName } from "@/lib/brand/metadata";
import { LEGAL } from "@/lib/legal/legal-copy";

export const metadata: Metadata = { title: "Términos del servicio" };

export default async function TerminosPage() {
  const name = metaName(await getBranding());
  return (
    <div className="pub-dark flex-1 bg-pub-night">
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-20 pt-32 sm:px-6">
      <h1 className="font-pub-serif text-3xl font-semibold text-pub-ink">Términos del servicio</h1>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Quiénes somos</h2>
        <p>
          {name} es una organización sin fines de lucro que acompaña a sus socios y
          pacientes en el trámite de REPROCANN y en la coordinación de turnos médicos.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Uso exclusivamente medicinal</h2>
        <p>{LEGAL.pie}</p>
        <p>{LEGAL.dispensa}</p>
        <p>{LEGAL.aporte}</p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Uso del sitio y de los canales de mensajes</h2>
        <p>
          Usás este sitio y nuestros canales de WhatsApp e Instagram para consultas, trámites y
          turnos. Los datos que nos des deben ser verdaderos y tuyos. Las respuestas automáticas
          son orientativas y no reemplazan la consulta con un profesional de la salud.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Datos personales</h2>
        <p>
          Tratamos tus datos como explicamos en la{" "}
          <Link className="underline" href="/privacidad">política de privacidad</Link>.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Cambios</h2>
        <p>
          Podemos actualizar estos términos. La versión vigente es la publicada en esta página.
        </p>
      </section>
    </div>
    </div>
  );
}
