import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { buildDeclaracionPdf, FirmaInvalidaError } from "@/lib/asociacion/declaracion-pdf";

// Declaración jurada firmada del lead, como PDF.
//   GET /admin/leads/:id/declaracion               -> se abre en el navegador (inline)
//   GET /admin/leads/:id/declaracion?descargar=1   -> se descarga (attachment)
// Se arma a partir de lo guardado como evidencia (texto exacto + firma). Solo staff.
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // El permiso de rol primero; la ONG sale de la sesión verificada (nunca del request): un lead de otra ONG no existe (404).
  const { tenantId } = await requirePermission("bandeja");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const { data, error } = await getTenantDb(tenantId)
    .from("leads")
    .select("dni,dj_firma,dj_texto,dj_firmada_at,dj_version,dj_hash")
    .eq("id", id)
    .maybeSingle();
  if (error) console.error("[declaracion] lectura falló", { id, error });
  if (!data?.dj_firma || !data.dj_texto) return new Response("Este lead no tiene declaración jurada firmada.", { status: 404 });

  const brand = await getBrandingForDocument(tenantId);
  let bytes: Uint8Array;
  try {
    bytes = await buildDeclaracionPdf({
      orgName: brand.displayName,
      texto: data.dj_texto,
      firma: data.dj_firma,
      firmadaAt: data.dj_firmada_at,
      version: data.dj_version,
      hash: data.dj_hash,
    });
  } catch (e) {
    // Firma guardada ilegible o fuera de tope: se informa sin armar el PDF (y sin decodificar la imagen).
    if (e instanceof FirmaInvalidaError) return new Response(e.message, { status: 422 });
    throw e;
  }

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  const name = `declaracion-jurada-${String(data.dni ?? id).replace(/\W/g, "")}.pdf`;
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
