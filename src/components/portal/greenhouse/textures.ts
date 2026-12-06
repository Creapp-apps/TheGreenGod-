import * as THREE from "three";
import { mulberry32 } from "@/lib/portal/greenhouse-layout";

type Draw = (g: CanvasRenderingContext2D, w: number, h: number, rnd: () => number) => void;

function make(size: number, seed: number, draw: Draw, srgb: boolean, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size, size, mulberry32(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (repeat) t.repeat.set(...repeat);
  return t;
}
export const color = (size: number, seed: number, draw: Draw, repeat?: [number, number]) => make(size, seed, draw, true, repeat);
export const data = (size: number, seed: number, draw: Draw, repeat?: [number, number]) => make(size, seed, draw, false, repeat);

/** Misma imagen con otro `repeat` (para cubrir superficies de distinto tamaño sin duplicar el canvas). */
export function withRepeat(t: THREE.Texture, x: number, y: number): THREE.Texture {
  const c = t.clone();
  c.repeat.set(x, y);
  c.needsUpdate = true;
  return c;
}

const grain = (g: CanvasRenderingContext2D, w: number, h: number, rnd: () => number, n: number, dark: string, light: string) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() < 0.55 ? dark : light;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
  }
};

/** Ladrillo visto: 4 columnas × 8 hileras, con juntas de mortero. */
export const brickColor: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#6c655a";
  g.fillRect(0, 0, w, h);
  const rows = 8, cols = 4, bh = h / rows, bw = w / cols;
  const pal = ["#6b3a2a", "#7b4531", "#5b3123", "#84543b", "#6f3d2c"];
  for (let r = 0; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const x = c * bw + (r % 2 ? bw / 2 : 0);
      g.fillStyle = pal[Math.floor(rnd() * pal.length)];
      g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
      g.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
      g.fillRect(x + 3, r * bh + bh * 0.6, bw - 6, bh * 0.4 - 3);
    }
  }
  grain(g, w, h, rnd, 2600, "rgba(20,10,5,0.25)", "rgba(220,190,160,0.12)");
};
export const brickBump: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#222";
  g.fillRect(0, 0, w, h);
  const rows = 8, cols = 4, bh = h / rows, bw = w / cols;
  for (let r = 0; r < rows; r++) for (let c = -1; c < cols; c++) {
    const x = c * bw + (r % 2 ? bw / 2 : 0);
    g.fillStyle = `rgb(${170 + rnd() * 60},${170 + rnd() * 60},${170 + rnd() * 60})`;
    g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
  }
  grain(g, w, h, rnd, 3000, "rgba(0,0,0,0.3)", "rgba(255,255,255,0.2)");
};

/** Adoquines de piedra cálida con juntas. */
export const paverColor: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#2a2722";
  g.fillRect(0, 0, w, h);
  const n = 4, s = w / n;
  const pal = ["#8d7f6c", "#7d7160", "#9a8a74", "#6f6556", "#8a6f58"];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    g.fillStyle = pal[Math.floor(rnd() * pal.length)];
    g.fillRect(c * s + 4, r * s + 4, s - 8, s - 8);
    const lg = g.createLinearGradient(c * s, r * s, c * s + s, r * s + s);
    lg.addColorStop(0, "rgba(255,255,255,0.08)");
    lg.addColorStop(1, "rgba(0,0,0,0.12)");
    g.fillStyle = lg;
    g.fillRect(c * s + 4, r * s + 4, s - 8, s - 8);
  }
  grain(g, w, h, rnd, 5000, "rgba(0,0,0,0.22)", "rgba(255,240,220,0.14)");
};
export const paverBump: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#1a1a1a";
  g.fillRect(0, 0, w, h);
  const n = 4, s = w / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    g.fillStyle = `rgb(${190 + rnd() * 50},${190 + rnd() * 50},${190 + rnd() * 50})`;
    g.fillRect(c * s + 4, r * s + 4, s - 8, s - 8);
  }
  grain(g, w, h, rnd, 5000, "rgba(0,0,0,0.35)", "rgba(255,255,255,0.25)");
};

/** Tablones de madera con veta. */
export const woodColor: Draw = (g, w, h, rnd) => {
  const rows = 6, ph = h / rows;
  for (let r = 0; r < rows; r++) {
    const base = 38 + rnd() * 22;
    g.fillStyle = `hsl(${28 + rnd() * 8}, 26%, ${base * 0.5}%)`;
    g.fillRect(0, r * ph, w, ph);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${rnd() < 0.5 ? "30,16,8" : "170,120,80"},${0.06 + rnd() * 0.12})`;
      g.lineWidth = 0.6 + rnd() * 1.4;
      const y = r * ph + rnd() * ph;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(w * 0.3, y + (rnd() - 0.5) * 6, w * 0.7, y + (rnd() - 0.5) * 6, w, y + (rnd() - 0.5) * 4);
      g.stroke();
    }
    g.fillStyle = "rgba(0,0,0,0.55)";
    g.fillRect(0, r * ph, w, 2.5);
  }
};

/** Tierra de cantero. */
export const soilColor: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#2a1d14";
  g.fillRect(0, 0, w, h);
  grain(g, w, h, rnd, 5000, "rgba(10,5,2,0.5)", "rgba(110,80,55,0.35)");
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(${90 + rnd() * 50},${80 + rnd() * 40},${65 + rnd() * 30},0.7)`;
    g.beginPath();
    g.arc(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 0, Math.PI * 2);
    g.fill();
  }
};

/** Terracota con vetas y salitre. */
export const terracottaColor: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#a4552f";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "70,25,10" : "230,170,130"},${0.04 + rnd() * 0.1})`;
    g.fillRect(0, rnd() * h, w, 2 + rnd() * 14);
  }
  grain(g, w, h, rnd, 2500, "rgba(60,20,8,0.25)", "rgba(240,225,200,0.2)");
};

/** Ruido gris para rugosidad y relieve del acero pintado. */
export const steelNoise: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#9a9a9a";
  g.fillRect(0, 0, w, h);
  grain(g, w, h, rnd, 6000, "rgba(0,0,0,0.35)", "rgba(255,255,255,0.3)");
  for (let i = 0; i < 25; i++) {
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.fillRect(rnd() * w, rnd() * h, 1, 20 + rnd() * 60);
  }
};

/** Suciedad y condensación del vidrio: más opaco donde hay goteo y mugre en los bordes (se usa como alphaMap). */
export const glassDirt: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#2c2c2c";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * w;
    const lg = g.createLinearGradient(0, 0, 0, h);
    lg.addColorStop(0, "rgba(255,255,255,0)");
    lg.addColorStop(0.2 + rnd() * 0.3, `rgba(255,255,255,${0.08 + rnd() * 0.2})`);
    lg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = lg;
    g.fillRect(x, 0, 1 + rnd() * 3, h);
  }
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(255,255,255,${0.1 + rnd() * 0.3})`;
    g.beginPath();
    g.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  const edge = g.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.75);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(255,255,255,0.35)");
  g.fillStyle = edge;
  g.fillRect(0, 0, w, h);
};

/** Luna con mares y cráteres. */
export const moonColor: Draw = (g, w, h, rnd) => {
  g.fillStyle = "#d9deea";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = `rgba(120,130,150,${0.15 + rnd() * 0.2})`;
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, 14 + rnd() * 40, 10 + rnd() * 28, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 70; i++) {
    const x = rnd() * w, y = rnd() * h, r = 2 + rnd() * 9;
    g.strokeStyle = "rgba(90,100,120,0.35)";
    g.lineWidth = 1;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.08)";
    g.fill();
  }
};

/** Halo suave (radial) para brillos aditivos. */
export const softGlow: Draw = (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.25, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
};

/** Haz de luz: se desvanece a lo largo (v) y hacia los costados (u). */
export const lightShaft: Draw = (g, w, h) => {
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = Math.abs(x / w - 0.5) * 2;
    const v = y / h; // 0 = junto a la puerta
    const a = Math.pow(1 - v, 1.6) * Math.pow(Math.max(0, 1 - u), 2.2);
    const i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
};
