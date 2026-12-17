/** Rectángulo visible de un logo (fracciones 0–1 del ancho y del alto de la imagen). */
export type LogoBounds = { l: number; t: number; r: number; b: number };

const ALPHA_MIN = 16;

/**
 * Mide dónde está lo visible de un logo con transparencia: los archivos suelen traer un margen vacío alrededor y, sin medirlo, no se puede
 * alinear el logo al borde de una tarjeta. `data` es RGBA (ImageData); null si no hay nada visible o los datos no coinciden con el tamaño.
 */
export function logoBounds(data: ArrayLike<number>, w: number, h: number): LogoBounds | null {
  if (!(w > 0 && h > 0) || data.length !== w * h * 4) return null;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > ALPHA_MIN) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { l: minX / w, t: minY / h, r: (maxX + 1) / w, b: (maxY + 1) / h };
}
