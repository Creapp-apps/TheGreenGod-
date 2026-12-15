import { degrees, type PDFImage, type PDFPage } from "pdf-lib";

/** Orientación EXIF (1 a 8) de un JPG; 1 si no tiene. Las fotos de celular suelen venir «de costado» con esta marca. */
export function jpegOrientation(b: Uint8Array): number {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let p = 2;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) return 1;
    const marker = b[p + 1];
    const len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const t = p + 10; // inicio del TIFF
      const little = b[t] === 0x49;
      const u16 = (o: number) => (little ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1]);
      const u32 = (o: number) => (little ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16) | (b[t + o + 3] << 24)) >>> 0 : ((b[t + o] << 24) | (b[t + o + 1] << 16) | (b[t + o + 2] << 8) | b[t + o + 3]) >>> 0);
      const ifd = u32(4);
      if (t + ifd + 2 > b.length) return 1;
      const n = u16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (t + e + 12 > b.length) return 1;
        if (u16(e) === 0x0112) {
          const v = u16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    if (marker === 0xda) return 1;
    p += 2 + len;
  }
  return 1;
}

/** Dibuja la imagen entera, derecha (corrige la orientación EXIF) y centrada dentro de la caja. Devuelve el alto usado. */
export function drawFitted(page: PDFPage, img: PDFImage, orientation: number, box: { x: number; y: number; w: number; h: number }): number {
  const rot = orientation === 6 ? -90 : orientation === 8 ? 90 : orientation === 3 ? 180 : 0;
  const quarter = rot === 90 || rot === -90;
  const dw = quarter ? img.height : img.width; // tamaño con que se ve ya derecha
  const dh = quarter ? img.width : img.height;
  const s = Math.min(box.w / dw, box.h / dh, 4);
  const w = dw * s;
  const h = dh * s;
  const bx = box.x + (box.w - w) / 2;
  const by = box.y + (box.h - h) / 2;
  const iw = img.width * s;
  const ih = img.height * s;
  if (rot === 0) page.drawImage(img, { x: bx, y: by, width: iw, height: ih });
  else if (rot === -90) page.drawImage(img, { x: bx, y: by + h, width: iw, height: ih, rotate: degrees(-90) });
  else if (rot === 90) page.drawImage(img, { x: bx + w, y: by, width: iw, height: ih, rotate: degrees(90) });
  else page.drawImage(img, { x: bx + w, y: by + h, width: iw, height: ih, rotate: degrees(180) });
  return h;
}
