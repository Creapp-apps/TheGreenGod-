import { notFound } from "next/navigation";
import { StrainForm } from "@/components/admin/catalogo/strain-form";
import { getStrain, planesDeGenetica } from "../actions";

export const dynamic = "force-dynamic";

export default async function EditarGeneticaPage({ params }: { params: Promise<{ id: string }> }) {
  const strain = await getStrain((await params).id);
  if (!strain) notFound();
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Editar genética</h1>
      <StrainForm strain={strain} incluidaEn={await planesDeGenetica(strain.id)} />
    </div>
  );
}
