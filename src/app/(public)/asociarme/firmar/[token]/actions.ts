"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimit } from "@/lib/publico/rate-limit";
import { asociacionDatosSchema, asociacionSchema, type AsociacionDatosInput } from "@/lib/publico/schemas";
import { buildDeclaracionJurada, type DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { consumeDraft, loadDraftByToken } from "@/lib/asociacion/borrador";
import { createAsociacionLead, loadOrg, toPatient } from "@/lib/asociacion/submit";

// Nunca se loguea el token, el borrador ni el diagnóstico.
// Todos los fallos del token (desconocido, vencido, usado, malformado) son indistinguibles.

type Db = ReturnType<typeof createAdminClient>;

async function draftToDatos(db: Db, token: string) {
  const draft = await loadDraftByToken(db, token);
  if (!draft) return null;
  const parsed = asociacionDatosSchema.safeParse({
    ...draft.data,
    edad: Number(draft.data.edad),
    consentimiento: true,
  });
  return parsed.success ? { conversationId: draft.conversationId, datos: parsed.data as AsociacionDatosInput } : "invalid";
}

export async function previewByToken(token: string): Promise<{ ok: true; doc: DjDocument } | { ok: false }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return { ok: false };
  const db = createAdminClient();
  const r = await draftToDatos(db, token);
  if (!r || r === "invalid") return { ok: false };
  const built = buildDeclaracionJurada(toPatient(r.datos), await loadOrg(db), new Date());
  if (!built.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false };
  }
  return { ok: true, doc: built.doc };
}

export async function submitByToken(token: string, firma: string): Promise<{ ok: boolean; error?: string }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) {
    return { ok: false, error: "demasiados_intentos" };
  }
  const db = createAdminClient();
  const r = await draftToDatos(db, token);
  if (!r) return { ok: false };
  if (r === "invalid") return { ok: false, error: "datos_invalidos" };
  const f = asociacionSchema.shape.firma.safeParse(firma);
  if (!f.success) return { ok: false, error: "datos_invalidos" };

  const res = await createAsociacionLead(db, r.datos, f.data, new Date());
  if (!res.ok) return res;
  // Solo tras crear el lead: se borran los datos y el token deja de valer.
  try {
    await consumeDraft(db, r.conversationId);
  } catch {
    console.error("[asociacion] no se pudo consumir el borrador");
  }
  return { ok: true };
}
