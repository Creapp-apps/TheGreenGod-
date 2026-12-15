"use server";

import { requirePermission } from "@/lib/auth/roles";
import { extractConsent, type ConsentExtractResult } from "@/lib/socios/consent-extract";

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Lee y verifica el consentimiento bilateral informado subido en «Armar legajo» y devuelve la información clínica. */
export async function analizarConsentimiento(formData: FormData): Promise<ConsentExtractResult | { ok: false; error: "fallo"; detalle: string }> {
  await requirePermission("socios.editar");
  const f = formData.get("file");
  if (!(f instanceof File) || !TYPES.has(f.type) || f.size > MAX_BYTES) return { ok: false, error: "fallo", detalle: "Subí un PDF, JPG, PNG o WebP de hasta 5 MB." };
  const str = (k: string) => String(formData.get(k) ?? "");
  return extractConsent(new Uint8Array(await f.arrayBuffer()), f.type, { nombre: str("nombre"), apellido: str("apellido"), dni: str("dni") });
}
