import type { Metadata } from "next";
import Link from "next/link";
import { getPrivacyContactEmail } from "@/lib/org/public-contact";

export const metadata: Metadata = { title: "Política de privacidad" };

export default async function PrivacidadPage() {
  const email = await getPrivacyContactEmail();
  return (
    <div className="pub-dark flex-1 bg-pub-night">
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-20 pt-32 sm:px-6">
      <h1 className="font-pub-serif text-3xl font-semibold text-pub-ink">
        Política de privacidad
      </h1>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Qué datos pedimos</h2>
        <p>
          Cuando completás el formulario de contacto, el trámite de REPROCANN o la reserva de un
          turno, te pedimos los datos necesarios para ese fin: nombre, teléfono, email y, en el
          trámite y los turnos, tu DNI y la información que cargues; en los turnos, también tu código de
          vinculación del REPROCANN. El trámite puede incluir datos
          de salud, que son datos sensibles.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Tu código de vinculación REPROCANN</h2>
        <p>
          Al reservar una consulta médica te pedimos tu código de vinculación del REPROCANN. Lo
          guardamos en tu expediente y lo ven únicamente el equipo autorizado del club y el
          profesional que te atiende. Lo usamos solo para vincular tu trámite y coordinar tu
          consulta; no lo compartimos con terceros ni lo usamos para otros fines. Es un dato
          vinculado a tu salud, por lo que lo tratamos como dato sensible. Podés pedir que lo
          corrijamos o lo eliminemos cuando quieras.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Para qué los usamos</h2>
        <p>
          Solo para responder tu consulta, gestionar tu trámite y coordinar tu atención médica. No
          los vendemos ni los usamos para otros fines.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Tu consentimiento</h2>
        <p>
          Guardamos tus datos únicamente si lo aceptás de forma expresa antes de enviarlos, de
          acuerdo con la Ley 25.326 de Protección de Datos Personales.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Tus derechos</h2>
        <p>
          Podés pedir acceso, rectificación o eliminación de tus datos en cualquier momento
          {email ? (
            <>
              {" "}escribiéndonos a <a className="underline" href={`mailto:${email}`}>{email}</a>
            </>
          ) : (
            " a través del formulario de contacto del sitio"
          )}
          . La Agencia de Acceso a la Información Pública es el órgano de control de la ley.
        </p>
        <p>
          Para borrar tus datos seguí las instrucciones en{" "}
          <Link className="underline" href="/eliminar-datos">Eliminación de datos</Link>.
        </p>
      </section>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Mensajes por WhatsApp e Instagram</h2>
        <p>
          Si nos escribís por WhatsApp o Instagram, recibimos tu nombre de perfil, tu número o
          identificador y el contenido de tus mensajes, a través de la plataforma de Meta. Los
          usamos solo para responderte y gestionar tu consulta. Meta trata esos datos según sus
          propias políticas.
        </p>
      </section>
    </div>
    </div>
  );
}
