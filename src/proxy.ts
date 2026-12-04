import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";

// Next.js 16: middleware.ts ahora es proxy.ts (export `proxy`).
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Solo /admin: refresca sesión, exige la ONG de la request y protege el back-office.
  // /plataforma/:path* se agrega con el panel de plataforma (Task 11); updateSession ya omite el chequeo de ONG ahí.
  matcher: ["/admin", "/admin/:path*"],
};
