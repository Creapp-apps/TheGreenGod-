import "server-only";
import sharp from "sharp";

/**
 * Saca el fondo blanco (o casi) de un logo para apoyarlo sobre un color de marca. Transición suave entre
 * 205 y 245 de "blancura" para no dejar halo. Devuelve PNG con alpha; null si sharp no puede leerlo.
 */
export async function knockOutWhite(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      const lo = Math.min(data[i], data[i + 1], data[i + 2]);
      const k = lo <= 205 ? 1 : lo >= 245 ? 0 : (245 - lo) / 40;
      data[i + 3] = Math.round(data[i + 3] * k);
    }
    const out = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .trim()
      .png()
      .toBuffer();
    return new Uint8Array(out);
  } catch {
    return null;
  }
}
