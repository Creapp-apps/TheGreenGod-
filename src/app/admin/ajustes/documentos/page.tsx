import { DocumentsManager } from "@/components/admin/ajustes/documents-manager";
import { listOrgDocuments } from "./actions";

export const dynamic = "force-dynamic";

export default async function DocumentosPage() {
  const files = await listOrgDocuments();
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Documentos</h2>
        <p className="text-sm text-neutral-500">
          Toda la documentación de la ONG en un solo lugar. Solo la ven los administradores.
        </p>
      </div>
      <DocumentsManager files={files} />
    </div>
  );
}
