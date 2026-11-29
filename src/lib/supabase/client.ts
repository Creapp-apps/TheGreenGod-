import { createBrowserClient as createSsrBrowserClient } from "@supabase/ssr";

// Cliente para el navegador / Client Components.
export function createBrowserClient() {
  return createSsrBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
