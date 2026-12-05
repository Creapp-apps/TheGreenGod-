/**
 * Tope de cuerpo de los webhooks públicos. WhatsApp Cloud puede mandar lotes de hasta ~3 MB: con un tope menor Meta recibiría
 * 413, reintentaría y terminaría descartando mensajes reales. 4 MB deja margen y sigue siendo barato (se corta antes del HMAC).
 */
export const WEBHOOK_BODY_MAX_BYTES = 4_000_000;

export type CappedBody = { ok: true; text: string } | { ok: false };

/**
 * Lee el cuerpo de un request como texto UTF-8 sin pasar de `maxBytes`. Corta apenas se pasa (no baja el resto) y devuelve
 * `{ ok: false }`: el llamador responde 413. Mira `content-length` primero (rechazo barato) pero no se confía en él: el
 * conteo real es el de los bytes leídos. Se usa ANTES de verificar la firma de un webhook: el tope no depende de ningún secreto.
 */
export async function readBodyCapped(request: Request, maxBytes: number): Promise<CappedBody> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await request.body?.cancel().catch(() => {});
    return { ok: false };
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: true, text: "" };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false };
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(all) };
}
