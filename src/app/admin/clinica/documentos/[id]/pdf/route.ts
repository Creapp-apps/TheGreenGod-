import { canProfile, getVerifiedProfile } from "@/lib/auth/roles";
import { patientContactIds } from "@/lib/auth/patients";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { buildDocumentPdf } from "@/lib/clinica/document-pdf";

// Documento clínico en PDF con la firma del médico que lo emitió.
//   GET /admin/clinica/documentos/:id/pdf               -> inline
//   GET /admin/clinica/documentos/:id/pdf?descargar=1   -> descarga
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND = { receta: "Receta", certificado: "Certificado", indicaciones: "Indicaciones" } as const;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const profile = await getVerifiedProfile();
  if (!profile || !profile.active || !canProfile(profile, "clinica.leer")) return new Response("Not found", { status: 404 });
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const db = getTenantDb(profile.tenantId);
  const { data } = await db.from("clinical_documents").select("id,member_id,doctor_id,kind,title,body,issued_on").eq("id", id).maybeSingle();
  const d = data as { id: string; member_id: string; doctor_id: string | null; kind: keyof typeof KIND; title: string; body: string; issued_on: string } | null;
  if (!d) return new Response("Not found", { status: 404 });

  const { data: m } = await db.from("members").select("contact_id,first_name,last_name,dni").eq("id", d.member_id).maybeSingle();
  const member = m as { contact_id: string; first_name: string; last_name: string; dni: string } | null;
  if (!member) return new Response("Not found", { status: 404 });
  // El médico solo ve los documentos de sus pacientes; la presidencia, todos.
  if (canProfile(profile, "clinica.escribir")) {
    if (!profile.doctor_id || !(await patientContactIds(db, profile.doctor_id)).has(member.contact_id)) return new Response("Not found", { status: 404 });
  }

  const { data: doc } = d.doctor_id ? await db.from("doctors").select("full_name,matricula,signature_path").eq("id", d.doctor_id).maybeSingle() : { data: null };
  const doctor = doc as { full_name: string; matricula: string | null; signature_path: string | null } | null;

  let signature: Uint8Array | null = null;
  if (doctor?.signature_path) {
    try {
      const url = await getTenantStorage(profile.tenantId).signedUrl("org-documents", doctor.signature_path, 60);
      const res = await fetch(url);
      if (res.ok) signature = new Uint8Array(await res.arrayBuffer());
    } catch {
      signature = null;
    }
  }

  const brand = await getBrandingForDocument(profile.tenantId);
  const logo = await fetchLogoBytes(brand.logoMarkUrl, profile.tenantId);
  const [y, mo, day] = d.issued_on.split("-");
  const bytes = await buildDocumentPdf({
    brandName: brand.displayName || "MiONG",
    kindLabel: KIND[d.kind] ?? "Documento",
    title: d.title,
    body: d.body,
    issuedOn: `${day}/${mo}/${y}`,
    patient: `${member.first_name} ${member.last_name} (DNI ${member.dni})`,
    doctor: doctor?.full_name ?? "Profesional",
    matricula: doctor?.matricula ?? null,
    signature,
    logo,
  });
  const download = new URL(request.url).searchParams.get("descargar") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${d.kind}-${d.issued_on}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
