import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { buildDonationReceiptPdf, formatReceiptNumber } from "@/lib/finanzas/donation-receipt";
import { todayAR } from "@/lib/finanzas/ledger";

// Recibo interno de una donación. GET /admin/contable/donaciones/:id/recibo
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requirePermission("contabilidad");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const db = getTenantDb(tenantId);
  const { data } = await db.from("donations").select("receipt_number,donor_name,donor_dni_cuit,amount,campaign,movement_id").eq("id", id).maybeSingle();
  const d = data as { receipt_number: number; donor_name: string; donor_dni_cuit: string | null; amount: number | string; campaign: string | null; movement_id: string } | null;
  if (!d) return new Response("Not found", { status: 404 });
  const [{ data: mov }, { data: settings }] = await Promise.all([
    db.from("finance_movements").select("occurred_on").eq("id", d.movement_id).maybeSingle(),
    db.from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle(),
  ]);
  const org = parseOrg((settings as { value?: unknown } | null)?.value);
  const bytes = await buildDonationReceiptPdf({
    receiptNumber: d.receipt_number,
    date: (mov as { occurred_on: string } | null)?.occurred_on ?? todayAR(),
    donorName: d.donor_name,
    donorDniCuit: d.donor_dni_cuit,
    amount: Number(d.amount),
    campaign: d.campaign,
    org: { name: org.legal_name ?? org.display_name ?? "", cuit: org.cuit, address: org.legal_address },
  });
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="recibo-${formatReceiptNumber(d.receipt_number)}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
