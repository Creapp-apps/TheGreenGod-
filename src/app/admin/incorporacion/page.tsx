import { requirePermission } from "@/lib/auth/roles";
import { LiveRefresh } from "@/components/admin/live-refresh";
import { DjOverview } from "@/components/admin/incorporacion/dj-estado-ui";
import { Board } from "@/components/admin/incorporacion/board";
import { getBoardPlan, listAssignees, listBoard } from "./actions";

export const dynamic = "force-dynamic";

export default async function IncorporacionPage({ searchParams }: { searchParams: Promise<{ abrir?: string }> }) {
  await requirePermission("socios.editar");
  const { abrir } = await searchParams;
  const [cards, plan, assignees] = await Promise.all([listBoard(), getBoardPlan(), listAssignees()]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Incorporación</h1>
        <p className="text-sm text-neutral-500">
          Seguimiento de cada paciente según su estado real. Se suman desde su chat con «Enviar a incorporaciones»; arrastrá la tarjeta a la columna que corresponde.
        </p>
      </div>

      <LiveRefresh />
      <DjOverview cards={cards} />
      <Board initialCards={cards} assignees={assignees} plan={plan} initialOpenId={abrir && cards.some((c) => c.id === abrir) ? abrir : null} />
    </div>
  );
}
