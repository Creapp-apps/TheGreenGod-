import { planNames } from "../actions";
import { StrainForm } from "@/components/admin/catalogo/strain-form";

export default async function NuevaGeneticaPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Nueva genética</h1>
      <StrainForm planNames={await planNames()} />
    </div>
  );
}
