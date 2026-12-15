"use server";

import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { loadOrg } from "@/lib/asociacion/submit";
import { checkCredentialFile, cultivoAlert, mergeResults, type CredentialResult } from "@/lib/socios/credential-check";

const MAX_FILES = 2;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Lee y verifica la credencial REPROCANN subida en «Armar legajo» (1 archivo con ambas caras, o frente y dorso por separado). */
export async function analizarCredencial(formData: FormData): Promise<CredentialResult> {
  const { tenantId } = await requirePermission("socios.editar");
  const files = formData.getAll("file").filter((f): f is File => f instanceof File).slice(0, MAX_FILES + 1);
  if (files.length < 1 || files.length > MAX_FILES) return { ok: false, error: "fallo", detalle: "Subí la credencial: un archivo con las dos caras, o el frente y el dorso." };
  for (const f of files) if (!TYPES.has(f.type) || f.size > MAX_BYTES) return { ok: false, error: "fallo", detalle: "Subí un PDF, JPG, PNG o WebP de hasta 5 MB." };
  const str = (k: string) => String(formData.get(k) ?? "");
  const expected = { nombre: str("nombre"), apellido: str("apellido"), dni: str("dni") };
  const results = await Promise.all(files.map(async (f) => checkCredentialFile(new Uint8Array(await f.arrayBuffer()), f.type, expected)));
  const merged = mergeResults(results);
  if (!merged.ok) return merged;
  // Cultivo distinto del de la ONG = alerta (el paciente debe actualizar su REPROCANN antes de dar el alta).
  const alert = cultivoAlert(merged.observado, (await loadOrg(getTenantDb(tenantId))).cultivo_address);
  return alert ? { ...merged, alertas: [alert] } : merged;
}
