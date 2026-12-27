import type { Metadata } from "next";
import { DeclaracionPorLink } from "@/components/publico/asociacion/declaracion-por-link";
import { RateLimitedNotice } from "@/components/publico/rate-limited-notice";
import { getPublicChatNumber } from "@/lib/integrations/service";
import { whatsappChatUrl } from "@/lib/publico/whatsapp-link";
import { getTenant } from "@/lib/tenant/current";
import { declaracionPageData } from "./actions";

export const metadata: Metadata = {
  title: "Declaración jurada",
  robots: { index: false, follow: false },
};

export default async function DeclaracionPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await declaracionPageData(token);
  const shell = (children: React.ReactNode) => (
    <div className="flex-1 bg-pub-night">
      <section className="mx-auto max-w-2xl px-4 pb-16 pt-28 text-center sm:px-6 md:pt-32">{children}</section>
    </div>
  );
  if (data.state === "limited") return shell(<RateLimitedNotice seconds={data.retryAfter} />);
  if (data.state === "invalid") {
    return shell(
      <div className="rounded-2xl border border-pub-line-dark bg-pub-night-2/40 p-6 sm:p-8">
        <h1 className="font-pub-serif text-2xl font-semibold text-pub-on-night">Link no disponible</h1>
        <p className="mt-4 text-pub-on-night-dim">El link no es válido o venció. Pedile uno nuevo al equipo de la ONG.</p>
      </div>,
    );
  }
  const chatNumber = await getPublicChatNumber((await getTenant()).id).catch(() => null);
  return shell(
    <>
      <h1 className="font-pub-serif text-3xl font-semibold text-pub-on-night sm:text-4xl">Declaración jurada</h1>
      <div className="mt-8 rounded-2xl border border-pub-line-dark bg-pub-night-2/40 p-6 sm:p-8">
        <DeclaracionPorLink token={token} yaFirmada={data.state === "firmada"} chatUrl={whatsappChatUrl(chatNumber)} />
      </div>
    </>,
  );
}
