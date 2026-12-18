import type { Metadata } from "next";
import { FirmarPorLink } from "@/components/publico/asociacion/firmar-por-link";
import { getPublicChatNumber } from "@/lib/integrations/service";
import { whatsappChatUrl } from "@/lib/publico/whatsapp-link";
import { getTenant } from "@/lib/tenant/current";
import { RateLimitedNotice } from "@/components/publico/rate-limited-notice";
import { firmarPageData } from "./actions";

export const metadata: Metadata = {
  title: "Documentos y declaración jurada",
  robots: { index: false, follow: false },
};

export default async function FirmarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await firmarPageData(token);
  if (data.state === "limited") {
    return (
      <div className="flex-1 bg-pub-night">
        <section className="mx-auto max-w-2xl px-4 pb-16 pt-28 text-center sm:px-6 md:pt-32">
          <RateLimitedNotice seconds={data.retryAfter} />
        </section>
      </div>
    );
  }
  const r = data.state === "ok" ? ({ ok: true, doc: data.doc } as const) : ({ ok: false } as const);
  const status = { needsCode: data.state === "ok" && data.needsCode };
  const initialDocs = data.state === "ok" ? data.docs : {};
  const solicitud = data.state === "ok" ? data.solicitud : null;
  const solicitudFirmada = data.state === "ok" ? data.solicitudFirmada : false;
  const cultivo = data.state === "ok" ? data.cultivo : null;
  // Número de chat de la ONG del pedido (nunca una variable de entorno compartida).
  const chatNumber = r.ok ? await getPublicChatNumber((await getTenant()).id).catch(() => null) : null;

  return (
    <div className="flex-1 bg-pub-night">
      <section className="mx-auto max-w-2xl px-4 pb-16 pt-28 text-center sm:px-6 md:pt-32">
        {r.ok ? (
          <>
            <h1 className="font-pub-serif text-3xl font-semibold text-pub-on-night sm:text-4xl">
              Completá tu solicitud
            </h1>
            <div className="mt-8 rounded-2xl border border-pub-line-dark bg-pub-night-2/40 p-6 sm:p-8">
              <FirmarPorLink token={token} doc={r.doc} solicitud={solicitud} solicitudFirmada={solicitudFirmada} needsCode={status.needsCode} initialDocs={initialDocs} initialCultivo={cultivo} chatUrl={whatsappChatUrl(chatNumber)} />
            </div>
          </>
        ) : (
          <div className="rounded-2xl border border-pub-line-dark bg-pub-night-2/40 p-6 sm:p-8">
            <h1 className="font-pub-serif text-2xl font-semibold text-pub-on-night">Link no disponible</h1>
            <p className="mt-4 text-pub-on-night-dim">
              El link no es válido o venció. Pedile a nuestro asistente uno nuevo por WhatsApp.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
