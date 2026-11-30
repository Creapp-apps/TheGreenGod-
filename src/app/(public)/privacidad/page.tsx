import type { Metadata } from "next";

export const metadata: Metadata = { title: "Política de privacidad" };

export default function PrivacidadPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pb-12 pt-28 sm:px-6">
      <h1 className="font-pub-serif text-3xl font-semibold text-pub-ink">
        Política de privacidad
      </h1>
      <section className="space-y-2 leading-relaxed text-pub-muted">
        <h2 className="font-pub-serif text-xl font-semibold text-pub-ink">Qué datos pedimos</h2>
        <p>
          Cuando completás el formulario de contacto, el trámite de REPROCANN o la reserva de un
          turno, te pedimos los datos necesarios para ese fin: nombre, teléfono, email y, en el
          trámite y los turnos, tu DNI y la información que cargues. El trámite puede incluir datos
          de salud, que son datos sensibles.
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
          escribiéndonos a [correo de contacto]. La Agencia de Acceso a la Información Pública es
          el órgano de control de la ley.
        </p>
      </section>
    </div>
  );
}
