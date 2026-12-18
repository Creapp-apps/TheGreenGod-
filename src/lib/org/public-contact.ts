import "server-only";
import { requestTenantDb, rethrowTenantDenial } from "@/lib/tenant/request-db";
import { formatCuit, ORG_SETTINGS_KEY, parseOrg } from "./settings";

export type PublicContact = {
  email: string | null;
  phone: string | null;
  address: string | null;
  /** Razón social tal como está cargada en Ajustes (se muestra siempre: Meta y otros la piden en el sitio). */
  legalName: string | null;
  cuit: string | null;
  /** N° de inscripción de la ONG ante REPROCANN (sello legal del sitio). */
  reprocann: string | null;
};

// Datos de contacto que el pie de página del sitio muestra al público. Respeta los interruptores
// de Ajustes: lo oculto o vacío llega como null. Ante cualquier falla no se muestra nada.
export async function getPublicContact(): Promise<PublicContact> {
  const db = await requestTenantDb();
  try {
    const { data } = await db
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
      legalName: o.legal_name,
      cuit: o.cuit ? formatCuit(o.cuit) : null,
      reprocann: o.reprocann_registration,
    };
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[footer] getPublicContact falló", e);
    return { email: null, phone: null, address: null, legalName: null, cuit: null, reprocann: null };
  }
}

// Correo para ejercer derechos sobre datos personales (política de privacidad y eliminación de
// datos). A diferencia del pie de página, NO respeta el interruptor "mostrar correo": la ley
// exige un canal de contacto visible. Si no hay correo cargado devuelve null.
export async function getPrivacyContactEmail(): Promise<string | null> {
  const db = await requestTenantDb();
  try {
    const { data } = await db
      .from("business_settings")
      .select("value")
      .eq("key", ORG_SETTINGS_KEY)
      .maybeSingle();
    const o = parseOrg((data as { value?: unknown } | null)?.value);
    return o.contact_email || null;
  } catch (e) {
    rethrowTenantDenial(e);
    console.error("[privacidad] getPrivacyContactEmail falló", e);
    return null;
  }
}
