import { listAlerts } from "@/lib/platform/alerts";
import { can, requirePlatformCapability } from "@/lib/platform/capabilities";
import { AlertList } from "@/components/plataforma/alert-list";

export const dynamic = "force-dynamic";
export const metadata = { title: "Alertas" };

export default async function AlertsPage() {
  const admin = await requirePlatformCapability("alerts:read");
  const alerts = await listAlerts({ open: true });
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">Alertas abiertas</h1>
      <AlertList alerts={alerts} canResolve={can(admin.role, "alerts:resolve")} />
    </div>
  );
}
