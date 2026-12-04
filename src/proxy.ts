import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";

// Next.js 16: middleware.ts ahora es proxy.ts (export `proxy`).
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // /admin: refresca sesión, exige la ONG de la request y protege el back-office.
  // /plataforma: refresca la sesión y exige que haya una (salvo /plataforma/login); sin chequeo de ONG.
  // El permiso real del panel de plataforma (tenant `_platform`, platform_admins y MFA) lo exige requirePlatformAdmin.
  matcher: ["/admin", "/admin/:path*", "/plataforma", "/plataforma/:path*"],
};
