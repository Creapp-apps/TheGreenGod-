import { redirect } from "next/navigation";

// La firma vive dentro de Configuración.
export default function MiFirmaPage() {
  redirect("/admin/configuracion?tab=firma");
}
