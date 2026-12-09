import { BotFaqForm } from "@/components/admin/ajustes/bot-faq-form";
import { BotFaqExtraForm } from "@/components/admin/ajustes/bot-faq-extra-form";
import { getBotFaq, getBotFaqExtra } from "./actions";

export const dynamic = "force-dynamic";

export default async function BotPage() {
  const [faq, extras] = await Promise.all([getBotFaq(), getBotFaqExtra()]);
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Consultas del bot</h2>
        <p className="text-sm text-neutral-500">
          Lo que el bot de WhatsApp e Instagram contesta sobre valores y confianza. Los datos marcados como obligatorios
          hay que completarlos: sin ellos el bot da respuestas incompletas. Los médicos que se muestran son los activos: solo nombre, matrícula,
          especialidad y REFEPS.
        </p>
      </div>
      <BotFaqForm defaultValues={faq} />
      <BotFaqExtraForm defaultValues={extras} />
    </div>
  );
}
