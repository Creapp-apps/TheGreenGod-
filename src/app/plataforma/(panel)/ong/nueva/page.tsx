import { listPlans } from "@/lib/platform/admin";
import { requirePlatformCapability } from "@/lib/platform/capabilities";
import { ProvisionForm } from "@/components/plataforma/provision-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nueva ONG" };

export default async function NewTenantPage() {
  await requirePlatformCapability("tenants:write");
  const plans = await listPlans();
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="font-(family-name:--font-pub-serif) text-2xl font-semibold text-pub-ink">Nueva ONG</h1>
      <ProvisionForm plans={plans} />
    </div>
  );
}
