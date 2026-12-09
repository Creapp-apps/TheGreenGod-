import { IncorporacionForm } from "@/components/admin/ajustes/incorporacion-form";
import { getPlan } from "./actions";

export const dynamic = "force-dynamic";

export default async function IncorporacionPage() {
  const plan = await getPlan();
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Incorporación de socios</h2>
        <p className="text-sm text-neutral-500">
          Lo que le explicás a quien se quiere asociar: el alta, la membresía mensual y si el alta se descuenta. Los pasos son
          siempre los mismos; los valores los definís vos. El alta y la membresía mensual son obligatorias: sin
          ellas el bot no puede informar el plan y no se puede pasar una persona a «Condiciones aceptadas».
        </p>
      </div>
      <IncorporacionForm defaultValues={plan} />
    </div>
  );
}
