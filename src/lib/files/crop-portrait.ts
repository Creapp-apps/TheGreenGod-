"use client";

/** Recorta el retrato del DNI (caja [ymin, xmin, ymax, xmax] en milésimas) y lo gira para dejarlo derecho. Devuelve un JPG chico. */
export async function cropPortrait(file: File, caja: [number, number, number, number], rotacion: 0 | 90 | 180 | 270, maxSide = 720): Promise<File> {
  // La IA vio la imagen con su orientación EXIF aplicada: el bitmap se decodifica igual.
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const pad = 0.04; // un poco de aire alrededor de la cara
    const [y0, x0, y1, x1] = caja;
    const h = bmp.height;
    const w = bmp.width;
    const sx = Math.max(0, (x0 / 1000 - pad * ((x1 - x0) / 1000)) * w);
    const sy = Math.max(0, (y0 / 1000 - pad * ((y1 - y0) / 1000)) * h);
    const sw = Math.min(w - sx, ((x1 - x0) / 1000) * w * (1 + 2 * pad));
    const sh = Math.min(h - sy, ((y1 - y0) / 1000) * h * (1 + 2 * pad));
    if (sw < 40 || sh < 40) throw new Error("recorte_chico");
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const cw = Math.round(sw * scale);
    const ch = Math.round(sh * scale);
    const quarter = rotacion === 90 || rotacion === 270;
    const canvas = document.createElement("canvas");
    canvas.width = quarter ? ch : cw;
    canvas.height = quarter ? cw : ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotacion * Math.PI) / 180);
    ctx.drawImage(bmp, sx, sy, sw, sh, -cw / 2, -ch / 2, cw, ch);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    if (!blob) throw new Error("canvas");
    return new File([blob], "foto-legajo.jpg", { type: "image/jpeg" });
  } finally {
    bmp.close();
  }
}

/** Gira una imagen (para corregir la foto de legajo que quedó al revés) y devuelve un JPG nuevo. */
export async function rotateImageFile(file: File, deg: 90 | 180 | 270): Promise<File> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const quarter = deg !== 180;
    const canvas = document.createElement("canvas");
    canvas.width = quarter ? bmp.height : bmp.width;
    canvas.height = quarter ? bmp.width : bmp.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.9));
    if (!blob) throw new Error("canvas");
    return new File([blob], file.name, { type: "image/jpeg" });
  } finally {
    bmp.close();
  }
}
