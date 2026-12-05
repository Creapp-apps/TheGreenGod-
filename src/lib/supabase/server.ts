import { createServerClient as createSsrClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";

export { SESSION_COOKIE_OPTIONS };

// Cliente para Server Components / Server Actions / Route Handlers.
// Maneja las cookies de sesión de Supabase (RLS con el usuario logueado).
// cookies() es async en Next 16 (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/cookies.md).
export async function createServerClient() {
  const cookieStore = await cookies();

  return createSsrClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: SESSION_COOKIE_OPTIONS,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Llamado desde un Server Component (Next no deja escribir cookies al renderizar):
            // ignorable, el proxy refresca o limpia la sesión en el próximo request.
          }
        },
      },
    },
  );
}
