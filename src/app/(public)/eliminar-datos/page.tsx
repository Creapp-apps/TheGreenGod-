import type { Metadata } from "next";
import Link from "next/link";
import { getPrivacyContactEmail } from "@/lib/org/public-contact";

export const metadata: Metadata = { title: "Eliminación de datos" };

export default async function EliminarDatosPage() {
  const email = await getPrivacyContactEmail();
  return (
    <div className="pub-dark flex-1 bg-pub-night">
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-20 pt-32 sm:px-6">
      <h1 className="font-pub-serif text-3xl font-semibold text-pub-ink">Eliminación de datos</h1>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <p>
          Podés pedir que borremos los datos personales que nos diste: los del formulario, el
          trámite, los turnos y las conversaciones por WhatsApp o Instagram.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Cómo pedirlo</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Escribinos
            {email ? (
              <>
                {" "}a <a className="underline" href={`mailto:${email}`}>{email}</a>
              </>
            ) : (
              " desde el formulario de contacto del sitio"
            )}
            {" "}con el asunto «Eliminar mis datos».
          </li>
          <li>Indicá tu nombre y tu DNI, o el número o usuario desde el que nos escribiste.</li>
          <li>Verificamos que seas vos y procesamos el pedido.</li>
        </ol>
        <p>
          Respondemos dentro de los plazos de la Ley 25.326. Podemos conservar cierta información
          si una norma nos obliga a hacerlo (por ejemplo, registros de atención médica).
        </p>
      </section>
      <p className="text-sm text-pub-muted">
        Más información en la <Link className="underline" href="/privacidad">política de privacidad</Link>.
      </p>
    </div>
    </div>
  );
}
