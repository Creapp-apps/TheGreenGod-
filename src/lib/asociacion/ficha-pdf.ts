// «Ficha de socio»: PDF con los datos cargados en el trámite de asociación, con la marca de la ONG.
// Se arma de a poco desde el borrador (lo que falta sale como «—»); lo firma nadie: es una ficha interna del equipo.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import { sniffImageType } from "@/lib/brand/assets";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import type { FilaTramite } from "./datos-tramite";

export type FichaPdfInput = {
  brandName: string;
  /** Color de marca `#rrggbb` para la franja y los títulos (inválido = verde neutro). */
  primary: string;
  logo: Uint8Array | null;
  issuedOn: string; // dd/mm/aaaa
  filas: FilaTramite[];
};

const W = 595.28;
const H = 841.89;
const MX = 56;
const LABEL_W = 150;

/** Secciones de la ficha (por paso del bot que carga cada dato). */
const SECCIONES: { titulo: string; pasos: string[] }[] = [
  { titulo: "Datos personales", pasos: ["a_nombre", "a_nacimiento", "a_dni", "a_email", "a_telefono"] },
  { titulo: "REPROCANN", pasos: ["a_codigo"] },
  { titulo: "Domicilio", pasos: ["a_domicilio", "a_localidad", "a_provincia"] },
  { titulo: "Médico tratante y diagnóstico", pasos: ["a_medico", "a_matricula", "a_diagnostico"] },
];

export function hexToRgb(hex: string) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : rgb(0.18, 0.36, 0.27);
}

export function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      // Una «palabra» más ancha que la columna (un email largo) se corta por caracteres para no salirse de la hoja.
      let w = word;
      while (font.widthOfTextAtSize(w, size) > maxW && w.length > 1) {
        let n = w.length;
        while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > maxW) n--;
        if (line) out.push(line);
        line = "";
        out.push(w.slice(0, n));
        w = w.slice(n);
      }
      const t = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
      else {
        if (line) out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

export async function buildFichaSocioPdf(i: FichaPdfInput): Promise<Uint8Array> {
  const brand = winAnsiSafe(sanitizeMetaText(i.brandName, 80) || "MiONG");
  const pdf = await PDFDocument.create();
  pdf.setTitle("Ficha de socio");
  pdf.setAuthor(brand);
  pdf.setProducer("MiONG");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = hexToRgb(i.primary);
  const ink = rgb(0.1, 0.12, 0.11);
  const muted = rgb(0.4, 0.43, 0.41);
  const line = rgb(0.85, 0.87, 0.86);

  let page: PDFPage = pdf.addPage([W, H]);
  const header = async () => {
    page.drawRectangle({ x: 0, y: H - 14, width: W, height: 14, color: accent });
    let y = H - 56;
    if (i.logo) {
      const kind = sniffImageType(i.logo);
      try {
        const img = kind === "image/png" ? await pdf.embedPng(i.logo) : kind === "image/jpeg" ? await pdf.embedJpg(i.logo) : null;
        if (img) {
          const s = Math.min(40 / img.height, 120 / img.width, 1);
          page.drawImage(img, { x: MX, y: y - img.height * s + 12, width: img.width * s, height: img.height * s });
        }
      } catch {
        /* sin logo */
      }
    }
    page.drawText(brand, { x: W - MX - bold.widthOfTextAtSize(brand, 12), y, size: 12, font: bold, color: ink });
    y -= 14;
    const fecha = `Emitida el ${winAnsiSafe(i.issuedOn)}`;
    page.drawText(fecha, { x: W - MX - font.widthOfTextAtSize(fecha, 9), y, size: 9, font, color: muted });
    y -= 40;
    return y;
  };
  let y = await header();
  page.drawText("Ficha de socio", { x: MX, y, size: 22, font: bold, color: accent });
  y -= 14;
  page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 1, color: accent });
  y -= 30;

  const nuevaPagina = async () => {
    page = pdf.addPage([W, H]);
    y = await header();
  };

  for (const sec of SECCIONES) {
    const filas = i.filas.filter((f) => sec.pasos.includes(f.paso));
    if (filas.length === 0) continue;
    if (y < 150) await nuevaPagina();
    page.drawText(sec.titulo.toUpperCase(), { x: MX, y, size: 9.5, font: bold, color: accent });
    y -= 8;
    page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.5, color: line });
    y -= 16;
    for (const f of filas) {
      const lines = wrap(winAnsiSafe(f.value ?? "—"), font, 10.5, W - MX * 2 - LABEL_W);
      const h = Math.max(lines.length, 1) * 14;
      if (y - h < 80) await nuevaPagina();
      page.drawText(winAnsiSafe(f.label), { x: MX, y, size: 9.5, font, color: muted });
      lines.forEach((l, n) => page.drawText(l, { x: MX + LABEL_W, y: y - n * 14, size: 10.5, font: f.value ? bold : font, color: f.value ? ink : muted }));
      y -= h + 6;
    }
    y -= 14;
  }

  const pages = pdf.getPages();
  pages.forEach((pg, n) => {
    pg.drawText("Documento confidencial: contiene datos personales y de salud. Uso interno del equipo.", { x: MX, y: 38, size: 7.5, font, color: muted });
    pg.drawText(`${n + 1}/${pages.length}`, { x: W - MX - 20, y: 38, size: 7.5, font, color: muted });
  });
  return pdf.save();
}
