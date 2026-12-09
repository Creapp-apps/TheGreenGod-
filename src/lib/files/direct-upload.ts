import { createBrowserClient } from "@/lib/supabase/client";

/**
 * Sube un archivo directo del navegador a Storage con el permiso firmado que dio el servidor (createUploadUrl).
 * Así no pasa por una función de Vercel, que corta con 413 todo pedido de más de ~4,5 MB.
 * `path` es la ruta completa y `token` el firmado: los dos vienen del servidor, nunca se arman acá.
 */
export async function uploadDirect(bucket: string, path: string, token: string, file: File): Promise<{ ok: boolean }> {
  const { error } = await createBrowserClient().storage.from(bucket).uploadToSignedUrl(path, token, file, { contentType: file.type, upsert: false });
  return { ok: !error };
}
