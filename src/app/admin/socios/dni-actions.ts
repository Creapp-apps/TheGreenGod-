"use server";

import { requirePermission } from "@/lib/auth/roles";
import { checkDniFiles, type DniResult } from "@/lib/socios/dni-check";

const MAX_FILES = 2;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Lee y verifica las fotos del DNI subidas en «Armar legajo» (frente, dorso, o ambos lados en un archivo). */
export async function analizarDni(formData: FormData): Promise<DniResult | { ok: false; error: "fallo"; detalle: string }> {
  await requirePermission("socios.editar");
  const files = formData.getAll("file").filter((f): f is File => f instanceof File).slice(0, MAX_FILES + 1);
  if (files.length < 1 || files.length > MAX_FILES) return { ok: false, error: "fallo", detalle: "Subí el DNI: una foto con los dos lados, o el frente y el dorso." };
  for (const f of files) if (!TYPES.has(f.type) || f.size > MAX_BYTES) return { ok: false, error: "fallo", detalle: "Subí un JPG, PNG, WebP o PDF de hasta 5 MB." };
  return checkDniFiles(await Promise.all(files.map(async (f) => ({ bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type }))));
}
