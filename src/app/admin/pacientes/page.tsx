import { requireAnyPermission } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

// Sección en construcción: «Pacientes» no es lo mismo que «Socios» y se va a diferenciar en la próxima iteración.
export default async function PacientesPage() {
  await requireAnyPermission("socios.todos", "socios.propios");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pacientes</h1>
        <p className="text-sm text-neutral-500">Esta sección se está armando.</p>
      </div>
    </div>
  );
}
