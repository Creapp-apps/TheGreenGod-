export const runtime = "nodejs"; // usa node:crypto

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// Los borradores contienen datos de salud (diagnóstico): no deben quedar vencidos
// (minimización de datos, Ley 25.326). Vercel Cron llama con Bearer ${CRON_SECRET}.

const TOKENLESS_TTL_MS = 48 * 60 * 60 * 1000;

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // falla cerrado
  const header = request.headers.get("authorization") ?? "";
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const db = createAdminClient();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const oldIso = new Date(now - TOKENLESS_TTL_MS).toISOString();
  const T = "asociacion_borradores";

  // Tres borrados secuenciales (sin repetir filas: cada uno ve lo que dejó el anterior).
  const steps = [
    // usados (aunque `data` no se haya limpiado)
    () => db.from(T).delete().not("used_at", "is", null).select("id"),
    // vencidos
    () => db.from(T).delete().lt("expires_at", nowIso).select("id"),
    // abandonados que nunca llegaron a un link
    () => db.from(T).delete().is("token_hash", null).lt("created_at", oldIso).select("id"),
  ];

  let deleted = 0;
  for (const step of steps) {
    const { data, error } = await step();
    if (error) {
      console.error("[cron limpiar-borradores] error", error.message);
      return NextResponse.json({ error: "delete_failed", deleted }, { status: 500 });
    }
    deleted += data?.length ?? 0;
  }

  console.log(`[cron limpiar-borradores] borrados: ${deleted}`);
  return NextResponse.json({ deleted });
}
