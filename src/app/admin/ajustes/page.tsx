import { OrgForm } from "@/components/admin/ajustes/org-form";
import { canProfile, getSessionProfile } from "@/lib/auth/roles";
import { getQuotaNotices } from "@/lib/usage/quotas";
import { getOrgSettings } from "./actions";

export const dynamic = "force-dynamic";

export default async function AjustesPage() {
  const org = await getOrgSettings();
  // Aviso de cupos (solo lectura) para quien administra usuarios (Presidente); la ONG sale de la sesión.
  const profile = await getSessionProfile();
  const notices = canProfile(profile, "roles") && profile ? await getQuotaNotices(profile.tenantId) : [];
  return (
    <div className="max-w-2xl space-y-4">
      {notices.map((n) => (
        <p key={n.kind} role="status" className={`rounded-md border px-3 py-2 text-sm ${n.full ? "border-red-300 bg-red-50 text-red-800" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
          {n.text}
        </p>
      ))}
      <div>
        <h2 className="text-base font-semibold">Datos legales</h2>
        <p className="text-sm text-neutral-500">
          Razón social, CUIT y registro REPROCANN: son obligatorios. Se usan en los documentos que genera la plataforma,
          como la declaración jurada del paciente.
        </p>
      </div>
      <OrgForm defaultValues={org} section="legal" />
    </div>
  );
}
