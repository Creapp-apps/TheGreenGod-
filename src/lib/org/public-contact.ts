import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ORG_SETTINGS_KEY, parseOrg } from "./settings";

export type PublicContact = { email: string | null; phone: string | null; address: string | null };

// Datos de contacto que el pie de página del sitio muestra al público. Respeta los interruptores
// de Ajustes: lo oculto o vacío llega como null. Ante cualquier falla no se muestra nada.
export async function getPublicContact(): Promise<PublicContact> {
  try {
    const { data } = await createAdminClient()
      .from("business_settings")
      .select("value")
      .eq("key", ORG_SETTINGS_KEY)
      .maybeSingle();
    const o = parseOrg((data as { value?: unknown } | null)?.value);
    const address = [o.legal_address, o.city, o.province].filter(Boolean).join(", ") || null;
    return {
      email: o.show_email ? o.contact_email : null,
      phone: o.show_phone ? o.contact_phone : null,
      address: o.show_address ? address : null,
    };
  } catch (e) {
    console.error("[footer] getPublicContact falló", e);
    return { email: null, phone: null, address: null };
  }
}
