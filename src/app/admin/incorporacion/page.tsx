import { requirePermission } from "@/lib/auth/roles";
import { Board } from "@/components/admin/incorporacion/board";
import { getBoardPlan, listAssignees, listBoard } from "./actions";

export const dynamic = "force-dynamic";

export default async function IncorporacionPage() {
  await requirePermission("socios.editar");
  const [cards, plan, assignees] = await Promise.all([listBoard(), getBoardPlan(), listAssignees()]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Incorporación</h1>
        <p className="text-sm text-neutral-500">
          Seguimiento de cada paciente según su estado real. Se suman desde su chat con «Enviar a incorporaciones»; arrastrá la tarjeta a la columna que corresponde.
        </p>
      </div>

      <Board initialCards={cards} assignees={assignees} plan={plan} />
    </div>
  );
}
