import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { DefinirClaveForm } from "./form";

export const dynamic = "force-dynamic";

export default async function DefinirClavePage() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?error=invitacion");
  return (
    <main className="flex min-h-dvh items-center justify-center bg-pub-mist px-5 py-10">
      <div className="w-full max-w-[420px] rounded-2xl border border-pub-line bg-white p-6 shadow-lg sm:p-8">
        <h1 className="font-pub-serif text-2xl font-semibold text-pub-ink">Elegí tu contraseña</h1>
        <p className="mt-1 text-sm text-pub-muted">Con ella vas a ingresar al sistema del club. Usá al menos 10 caracteres.</p>
        <DefinirClaveForm />
      </div>
    </main>
  );
}
