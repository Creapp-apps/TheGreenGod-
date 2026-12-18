import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { buildDeclaracionPdf, FirmaInvalidaError } from "@/lib/asociacion/declaracion-pdf";

// Nota de solicitud de membresía firmada del lead, como PDF.
//   GET /admin/leads/:id/solicitud               -> se abre en el navegador (inline)
//   GET /admin/leads/:id/solicitud?descargar=1   -> se descarga (attachment)
// Se arma a partir de lo guardado como evidencia en lead_firmas (texto exacto + firma). Solo staff.
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // El permiso de rol primero; la ONG sale de la sesión verificada (nunca del request): un lead de otra ONG no existe (404).
  const { tenantId } = await requirePermission("bandeja");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const db = getTenantDb(tenantId);
  const { data, error } = await db
    .from("lead_firmas")
    .select("texto,firma,firmada_at,version,hash")
    .eq("lead_id", id)
    .eq("kind", "solicitud_alta")
    .maybeSingle();
  if (error) console.error("[solicitud] lectura falló", { id, error });
  if (!data?.firma || !data.texto) return new Response("Este lead no tiene la solicitud de membresía firmada.", { status: 404 });
  const { data: lead } = await db.from("leads").select("dni").eq("id", id).maybeSingle();

  const brand = await getBrandingForDocument(tenantId);
  let bytes: Uint8Array;
  try {
    bytes = await buildDeclaracionPdf({
      orgName: brand.displayName,
      texto: data.texto,
      firma: data.firma,
      firmadaAt: data.firmada_at,
      version: data.version,
      hash: data.hash,
      pdfTitle: "Nota de solicitud de membresía",
    });
  } catch (e) {
    // Firma guardada ilegible o fuera de tope: se informa sin armar el PDF (y sin decodificar la imagen).
    if (e instanceof FirmaInvalidaError) return new Response(e.message, { status: 422 });
    throw e;
  }

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  const name = `solicitud-membresia-${String(lead?.dni ?? id).replace(/\W/g, "")}.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
