import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { getNavCounts } from "@/lib/admin/summary";
import { countMissingOrgDocs } from "@/lib/org/documents-status";

export const dynamic = "force-dynamic";

// Conteos para los badges del menú. Route handler (no Server Action) para que el sondeo
// no se encole detrás de otras acciones del panel, que Next ejecuta de a una.
export async function GET() {
  const db = await createServerClient();
  const { data } = await db.auth.getClaims();
  if (!data?.claims) return NextResponse.json({ error: "no_autorizado" }, { status: 401 });
  const { bandeja, turnos, expedientes } = await getNavCounts(db);
  const { data: prof } = await db.from("profiles").select("role").eq("id", data.claims.sub).maybeSingle();
  const documentos = await countMissingOrgDocs(db, prof?.role === "admin");
  return NextResponse.json({ bandeja, turnos, expedientes, documentos }, { headers: { "Cache-Control": "no-store" } });
}
