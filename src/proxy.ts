import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";

// Next.js 16: middleware.ts ahora es proxy.ts (export `proxy`).
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Solo /admin: refresca sesión y protege el back-office.
  matcher: ["/admin", "/admin/:path*"],
};
