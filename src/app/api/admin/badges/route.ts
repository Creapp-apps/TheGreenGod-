import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getNavCounts } from "@/lib/admin/summary";
import { getAjustesPending } from "@/lib/admin/ajustes-pending";
import { getVerifiedProfile } from "@/lib/auth/roles";
import { getProfilePending } from "@/lib/clinica/profile-pending";
import { visibleCounts } from "@/components/admin/nav-config";
import { can } from "@/lib/auth/permissions";
import { countOverdue } from "@/lib/incorporacion/overdue";

export const dynamic = "force-dynamic";

// Conteos para los badges del menú. Route handler (no Server Action) para que el sondeo
// no se encole detrás de otras acciones del panel, que Next ejecuta de a una.
// getVerifiedProfile exige que la ONG del JWT sea la del pedido (y cierra la sesión local si no):
// responde 401 en vez de redirigir, porque un 307 no le sirve al sondeo.
export async function GET() {
  const profile = await getVerifiedProfile();
  if (!profile || !profile.active) return NextResponse.json({ error: "no_autorizado" }, { status: 401 });
  const role = profile.role;
  const db = await createServerClient();
  const { bandeja, turnos, expedientes } = await getNavCounts(db);
  // Ajustes suma todos los indicadores de su sub-menú (documentos + marca).
  const ajustes = (await getAjustesPending(db, profile.tenantId, role === "presidente")).total;
  const configuracion = (await getProfilePending(profile)).total;
  // Solo quien ve Incorporación paga la consulta; visibleCounts deja en 0 al resto.
  const incorporacion = can(role, "socios.editar") ? await countOverdue(profile.tenantId) : 0;
  return NextResponse.json(visibleCounts(role, { bandeja, turnos, expedientes, ajustes, configuracion, incorporacion }), {
    headers: { "Cache-Control": "no-store" },
  });
}
