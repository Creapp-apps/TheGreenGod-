import { requireAnyPermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { fichaDisposition } from "@/lib/asociacion/ficha-nombre";
import { getMember } from "@/app/admin/socios/actions";
import { legajoChecklist } from "@/lib/socios/legajo";
import { parseFiles } from "@/lib/socios/member-extras";
import { buildLegajoPdf, legajoFileBase } from "@/lib/socios/legajo-pdf";

// «Legajo de paciente» en PDF (carátula, ficha, control de documentos y firmas).
//   GET /admin/legajo-socio/:memberId               -> se abre en el navegador
//   GET /admin/legajo-socio/:memberId?descargar=1   -> se descarga
// getMember aplica el alcance de la sesión (el médico, solo sus pacientes). Incluye datos de salud: no se cachea.
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requireAnyPermission("socios.todos", "socios.propios");
  const { id } = await params;
  const m = await getMember(id);
  if (!m) return new Response("Not found", { status: 404 });

  const { data } = await getTenantDb(tenantId).from("members").select("files").eq("id", id).maybeSingle();
  const files = parseFiles((data as { files?: unknown } | null)?.files);
  const brand = await getBrandingForDocument(tenantId);
  const logo = await fetchLogoBytes(brand.logoMarkUrl, tenantId);
  const bytes = await buildLegajoPdf({
    brandName: brand.displayName,
    primary: brand.palette.primary,
    logo,
    issuedOn: new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date()),
    member: { first_name: m.first_name, last_name: m.last_name, dni: m.dni, birth_date: m.birth_date, joined_at: m.joined_at, address: m.address, province: m.province, phone: m.contact?.phone ?? null, email: m.contact?.email ?? null },
    legajo: m.legajo,
    checklist: legajoChecklist(files),
  });

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": fichaDisposition(download ? "attachment" : "inline", legajoFileBase(m.first_name, m.last_name)),
      "Cache-Control": "private, no-store",
    },
  });
}
