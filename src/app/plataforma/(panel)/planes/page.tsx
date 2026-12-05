import { listPlans } from "@/lib/platform/admin";
import { can, requirePlatformCapability } from "@/lib/platform/capabilities";
import { PlanEditor } from "@/components/plataforma/plan-editor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Planes" };

export default async function PlansPage() {
  const admin = await requirePlatformCapability("tenants:read");
  const plans = await listPlans();
  const canWrite = can(admin.role, "plans:write");
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">Planes</h1>
      <p className="text-sm text-pub-muted">Editar un plan no cambia los topes de las ONG que ya lo tienen: se copian al asignarlo.</p>
      {canWrite ? (
        <>
          {plans.map((p) => (
            <PlanEditor key={p.id} plan={p} />
          ))}
          <h2 className="text-base font-semibold text-pub-ink">Nuevo plan</h2>
          <PlanEditor />
        </>
      ) : (
        <ul className="grid gap-2">
          {plans.map((p) => (
            <li key={p.id} className="rounded-xl border border-pub-line bg-white p-3 text-sm">
              <span className="font-semibold">{p.name}</span> · {p.messagesMonth ?? "sin tope"} mensajes · {p.nluMonth ?? "sin tope"} interpretaciones · {p.staffMax ?? "sin tope"} usuarios · {p.membersMax ?? "sin tope"} socios · {p.storageMb === null ? "sin tope" : `${p.storageMb} MB`} de archivos{p.active ? "" : " · inactivo"}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
