import { getPatientSession } from "@/lib/paciente/session";
import { loadOrderPdf } from "@/lib/paciente/order-data";
import { formatOrderNumber } from "@/lib/paciente/orders";

// Orden de dispensa en PDF del propio paciente (con sesión). GET /paciente/orden/:id  (?descargar=1 para bajarla)
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await getPatientSession();
  if (!me) return new Response("No autorizado", { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const r = await loadOrderPdf(me.tenantId, id, me.memberId);
  if (!r) return new Response("Not found", { status: 404 });
  const download = new URL(request.url).searchParams.get("descargar") === "1";
  return new Response(Buffer.from(r.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="orden-${formatOrderNumber(r.number)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
