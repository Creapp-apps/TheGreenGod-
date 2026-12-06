import * as THREE from "three";
import { mulberry32 } from "@/lib/portal/greenhouse-layout";

export type LeafKind = 0 | 1 | 2 | 3 | 4; // 0 ancha, 1 helecho, 2 ancha chica, 3 pasto, 4 hoja palmada de cannabis

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, seed: number) {
  const rnd = mulberry32(seed);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(8,40,20,0.10)" : "rgba(190,235,140,0.07)";
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 3);
  }
}

/** Hoja ancha con nervadura central y venas laterales. La base está abajo y la punta arriba. */
function broad(): HTMLCanvasElement {
  const W = 256, H = 512;
  const { c, g } = canvas(W, H);
  const outline = new Path2D();
  outline.moveTo(W / 2, H - 3);
  outline.bezierCurveTo(W * 0.0, H * 0.8, -W * 0.02, H * 0.26, W / 2, 3);
  outline.bezierCurveTo(W * 1.02, H * 0.26, W * 1.0, H * 0.8, W / 2, H - 3);
  const grad = g.createLinearGradient(0, H, 0, 0);
  grad.addColorStop(0, "#0d3b22");
  grad.addColorStop(0.5, "#2a7a3a");
  grad.addColorStop(1, "#74b955");
  g.fillStyle = grad;
  g.fill(outline);
  g.save();
  g.clip(outline);
  for (let i = 1; i <= 17; i++) {
    const y0 = H - i * (H / 18);
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(W / 2, y0);
      g.quadraticCurveTo(W / 2 + s * W * 0.25, y0 - H * 0.03, W / 2 + s * W * 0.55, y0 - H * 0.12);
      g.strokeStyle = "rgba(10,55,28,0.45)";
      g.lineWidth = 2.2;
      g.stroke();
      g.strokeStyle = "rgba(180,225,130,0.18)";
      g.lineWidth = 1;
      g.stroke();
    }
  }
  g.beginPath();
  g.moveTo(W / 2, H);
  g.lineTo(W / 2, 0);
  g.strokeStyle = "rgba(200,235,150,0.6)";
  g.lineWidth = 5;
  g.stroke();
  speckle(g, W, H, 4);
  g.restore();
  return c;
}

/** Fronda de helecho: raquis con folíolos que se achican hacia la punta. */
function fern(): HTMLCanvasElement {
  const W = 256, H = 512;
  const { c, g } = canvas(W, H);
  g.beginPath();
  g.moveTo(W / 2, H);
  g.quadraticCurveTo(W / 2 + 6, H / 2, W / 2, 0);
  g.strokeStyle = "#2a6a32";
  g.lineWidth = 4;
  g.stroke();
  const N = 30;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const y = H * (0.98 - t * 0.94);
    const len = W * 0.5 * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, 0.18 + (1 - t) * 0.82))) * (1 - t * 0.55);
    for (const s of [-1, 1]) {
      g.save();
      g.translate(W / 2, y);
      g.rotate(s * (1.05 + t * 0.15));
      const lg = g.createLinearGradient(0, 0, 0, -len);
      lg.addColorStop(0, "#1a5a2b");
      lg.addColorStop(1, `hsl(${100 + t * 12}, 50%, ${34 + t * 16}%)`);
      g.fillStyle = lg;
      g.beginPath();
      g.ellipse(0, -len / 2, len * 0.075 + 2, len / 2, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
  return c;
}

/** Mata de pasto: varias hojas finas y curvas. */
function grass(): HTMLCanvasElement {
  const W = 256, H = 256;
  const { c, g } = canvas(W, H);
  const rnd = mulberry32(12);
  for (let i = 0; i < 11; i++) {
    const bx = W * (0.2 + rnd() * 0.6);
    const tx = bx + (rnd() - 0.5) * W * 0.55;
    const ty = H * (0.03 + rnd() * 0.4);
    const w = 7 + rnd() * 9;
    const cx = bx + (tx - bx) * 0.25 + (rnd() - 0.5) * 20;
    const cy = H * 0.6;
    const lg = g.createLinearGradient(0, H, 0, ty);
    lg.addColorStop(0, "#14461f");
    lg.addColorStop(1, `hsl(${80 + rnd() * 20}, 55%, ${42 + rnd() * 14}%)`);
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(bx - w / 2, H);
    g.quadraticCurveTo(cx - w * 0.3, cy, tx, ty);
    g.quadraticCurveTo(cx + w * 0.3, cy, bx + w / 2, H);
    g.closePath();
    g.fill();
  }
  return c;
}

/** Hoja palmada: 7 folíolos lanceolados y aserrados que nacen de la base, con vena central clara. */
function palmate(): HTMLCanvasElement {
  const W = 512, H = 512;
  const { c, g } = canvas(W, H);
  const ox = W / 2, oy = H - 6;
  const rnd = mulberry32(44);
  const leaflets = [
    { a: 0, len: 0.97, w: 0.115 },
    { a: -0.4, len: 0.86, w: 0.105 }, { a: 0.4, len: 0.86, w: 0.105 },
    { a: -0.82, len: 0.68, w: 0.09 }, { a: 0.82, len: 0.68, w: 0.09 },
    { a: -1.25, len: 0.44, w: 0.07 }, { a: 1.25, len: 0.44, w: 0.07 },
  ];
  for (const L of leaflets) {
    const len = H * L.len, wmax = W * L.w;
    g.save();
    g.translate(ox, oy);
    g.rotate(L.a);
    const teeth = 11;
    const path = new Path2D();
    path.moveTo(0, 0);
    for (const side of [1, -1]) {
      const pts: [number, number][] = [];
      for (let i = 0; i <= teeth * 2; i++) {
        const t = i / (teeth * 2);
        const prof = Math.sin(Math.PI * Math.pow(t, 0.72));
        const tooth = i % 2 === 1 ? 1 : 0.62;
        pts.push([side * wmax * prof * tooth, -len * t]);
      }
      if (side === 1) pts.forEach(([x, y]) => path.lineTo(x, y));
      else [...pts].reverse().forEach(([x, y]) => path.lineTo(x, y));
    }
    path.closePath();
    const lg = g.createLinearGradient(0, 0, 0, -len);
    lg.addColorStop(0, "#0c3a1c");
    lg.addColorStop(0.55, "#1f6a2e");
    lg.addColorStop(1, "#3f8f3f");
    g.fillStyle = lg;
    g.fill(path);
    g.save();
    g.clip(path);
    for (let i = 1; i < teeth; i++) {
      const y = -len * (i / teeth);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(0, y * 0.98);
        g.lineTo(s * wmax * 0.95, y - len * 0.07);
        g.strokeStyle = "rgba(150,210,110,0.22)";
        g.lineWidth = 1.4;
        g.stroke();
      }
    }
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -len * 0.97);
    g.strokeStyle = "rgba(190,230,140,0.7)";
    g.lineWidth = 3.2;
    g.stroke();
    for (let i = 0; i < 160; i++) {
      g.fillStyle = rnd() < 0.5 ? "rgba(6,40,18,0.12)" : "rgba(170,225,120,0.07)";
      g.fillRect((rnd() - 0.5) * wmax * 2, -rnd() * len, 1 + rnd() * 2, 1 + rnd() * 3);
    }
    g.restore();
    g.restore();
  }
  return c;
}

export function leafTexture(kind: LeafKind): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(kind === 1 ? fern() : kind === 3 ? grass() : kind === 4 ? palmate() : broad());
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
