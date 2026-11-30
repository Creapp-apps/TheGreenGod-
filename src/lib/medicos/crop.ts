/** Área cuadrada de la imagen (en px de la imagen original) que se ve dentro del círculo. */
export function cropRect(
  img: { w: number; h: number },
  view: { zoom: number; offsetX: number; offsetY: number },
): { sx: number; sy: number; sSize: number } {
  const base = Math.min(img.w, img.h);
  const sSize = base / Math.max(1, view.zoom);
  const sx = clamp((img.w - sSize) / 2 + view.offsetX, 0, img.w - sSize);
  const sy = clamp((img.h - sSize) / 2 + view.offsetY, 0, img.h - sSize);
  return { sx, sy, sSize };
}

export function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}
