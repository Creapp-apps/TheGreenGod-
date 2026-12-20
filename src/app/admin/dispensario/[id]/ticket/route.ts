import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getClubTz, monthStartUtc } from "@/lib/time/zone";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { formatTicketNumber, sumByUnit, type Dispensation } from "@/lib/dispensario/dispensation";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { leerMembresia } from "@/lib/paciente/membresia";
import { loadPlans } from "@/lib/paciente/plans-store";
import { membresiaVigente } from "@/lib/paciente/plans";
import { buildTicketPdf } from "@/lib/dispensario/ticket-pdf";

// Comprobante de dispensa en PDF.
//   GET /admin/dispensario/:id/ticket               -> inline
//   GET /admin/dispensario/:id/ticket?descargar=1   -> descarga
// Se arma on-demand a partir de lo registrado (nombre y DNI quedaron copiados al momento de la entrega).
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // La ONG sale de la sesión verificada: una dispensa de otra ONG no existe para esta sesión (404).
  const { tenantId } = await requirePermission("dispensario");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const db = getTenantDb(tenantId);
  const { data } = await db
    .from("dispensations")
    .select("id,ticket_number,member_id,member_name,member_dni,strain_id,strain_name,product,quantity,unit,notes,dispensed_at,dispensed_by,voided_at,void_reason")
    .eq("id", id)
    .maybeSingle();
  if (!data) return new Response("Not found", { status: 404 });
  const d = { ...(data as Dispensation), quantity: Number((data as Dispensation).quantity) };

  const tz = await getClubTz(db);
  const from = await monthStartUtc(new Date(d.dispensed_at), tz);
  const [{ data: month }, { data: org }] = await Promise.all([
    db
      .from("dispensations")
      .select("quantity,unit,voided_at")
      .eq("member_id", d.member_id)
      .gte("dispensed_at", from.toISOString())
      .lte("dispensed_at", d.dispensed_at),
    db.from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle(),
  ]);

  // Marca de la ONG de la sesión (tenantId verificado): nombre, paleta y logo propio; sin logo si falla la descarga.
  const brand = await getBrandingForDocument(tenantId);
  const logo = await fetchLogoBytes(brand.logoMarkUrl, tenantId);
  // Membresía vigente del socio (solo el nombre del plan). Si la lectura falla, el comprobante sale igual, sin plan.
  const membershipName = await (async () => {
    try {
      const m = await leerMembresia(db, d.member_id);
      return m.slug ? (membresiaVigente(m.slug, await loadPlans(db))?.nombre ?? null) : null;
    } catch {
      return null;
    }
  })();
  const bytes = await buildTicketPdf({
    membershipName,
    brand,
    logo,
    dispensation: d,
    org: parseOrg((org as { value?: unknown } | null)?.value),
    tz,
    monthTotal: sumByUnit((month ?? []) as { quantity: number; unit: Dispensation["unit"]; voided_at: string | null }[]),
  });

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="comprobante-dispensa-${formatTicketNumber(d.ticket_number)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
