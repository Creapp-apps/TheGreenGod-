import { createBrowserClient as createSsrBrowserClient } from "@supabase/ssr";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";

// Cliente para el navegador / Client Components. Mismas cookies por host que el servidor (cookie-options.ts).
export function createBrowserClient() {
  return createSsrBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookieOptions: SESSION_COOKIE_OPTIONS },
  );
}
