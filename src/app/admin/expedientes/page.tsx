import { redirect } from "next/navigation";

// El listado general de trámites REPROCANN se dio de baja: el estado de cada trámite se ve en la ficha de la persona (Socios / Pacientes).
export default function ExpedientesPage(): never {
  redirect("/admin/socios");
}
