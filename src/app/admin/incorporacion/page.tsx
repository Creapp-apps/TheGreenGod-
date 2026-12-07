import Link from "next/link";
import { canProfile, requirePermission } from "@/lib/auth/roles";
import { isPlanConfigured } from "@/lib/incorporacion/plan";
import { Board } from "@/components/admin/incorporacion/board";
import { getBoardPlan, listAssignees, listBoard } from "./actions";

export const dynamic = "force-dynamic";

export default async function IncorporacionPage() {
  const profile = await requirePermission("socios.editar");
  const [cards, plan, assignees] = await Promise.all([listBoard(), getBoardPlan(), listAssignees()]);
  const configured = isPlanConfigured(plan);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Incorporación</h1>
        <p className="text-sm text-neutral-500">
          De la solicitud al socio al día. Arrastrá cada persona al paso siguiente, o usá el botón de la tarjeta.
        </p>
      </div>

      {!configured && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Todavía no cargaste el alta y la expensa, así que no se puede pasar a nadie a «Condiciones aceptadas».{" "}
          {canProfile(profile, "ajustes") ? (
            <Link href="/admin/ajustes/incorporacion" className="font-medium underline">
              Cargarlos en Ajustes
            </Link>
          ) : (
            "Pedile a quien administra la ONG que los cargue en Ajustes."
          )}
        </p>
      )}

      <Board
        initialCards={cards}
        assignees={assignees}
        planConfigured={configured}
        canRegisterAlta={canProfile(profile, "finanzas")}
        altaDefault={plan.alta_monto}
        plan={plan}
      />
    </div>
  );
}
