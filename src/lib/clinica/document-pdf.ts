import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import { sniffImageType } from "@/lib/brand/assets";

export type DocumentPdfInput = {
  brandName: string;
  kindLabel: string;
  title: string;
  body: string;
  issuedOn: string; // dd/mm/aaaa
  patient: string;
  doctor: string;
  matricula: string | null;
  /** Bytes PNG de la firma (o null: el PDF sale sin imagen, solo con la línea de firma). */
  signature: Uint8Array | null;
  logo: Uint8Array | null;
};

const W = 595.28; // A4
const H = 841.89;
const MX = 56;

function wrap(text: string, font: PDFFont, size: number, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    if (!para.trim()) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(t, size) <= maxW) line = t;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Receta, certificado o indicaciones en A4, con la firma del profesional estampada al pie. */
export async function buildDocumentPdf(i: DocumentPdfInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${i.kindLabel} - ${winAnsiSafe(i.patient)}`);
  pdf.setAuthor(winAnsiSafe(i.doctor));
  pdf.setProducer("MiONG");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.12, 0.11);
  const muted = rgb(0.4, 0.43, 0.41);
  let page = pdf.addPage([W, H]);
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
  page.drawText(winAnsiSafe(i.brandName), { x: W - MX - bold.widthOfTextAtSize(winAnsiSafe(i.brandName), 12), y, size: 12, font: bold, color: ink });
  y -= 14;
  const dateTxt = winAnsiSafe(i.issuedOn);
  page.drawText(dateTxt, { x: W - MX - font.widthOfTextAtSize(dateTxt, 10), y, size: 10, font, color: muted });
  y -= 44;
  page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.8, color: rgb(0.8, 0.82, 0.81) });
  y -= 30;
  page.drawText(winAnsiSafe(i.kindLabel).toUpperCase(), { x: MX, y, size: 9, font: bold, color: muted });
  y -= 20;
  for (const l of wrap(winAnsiSafe(i.title), bold, 18, W - 2 * MX)) {
    page.drawText(l, { x: MX, y, size: 18, font: bold, color: ink });
    y -= 24;
  }
  y -= 4;
  page.drawText(winAnsiSafe(`Paciente: ${i.patient}`), { x: MX, y, size: 11, font, color: ink });
  y -= 30;

  const footerNeeded = 130;
  for (const l of wrap(winAnsiSafe(i.body), font, 11.5, W - 2 * MX)) {
    if (y < footerNeeded + 20) {
      page = pdf.addPage([W, H]);
      y = H - 64;
    }
    if (l) page.drawText(l, { x: MX, y, size: 11.5, font, color: ink });
    y -= 16.5;
  }

  // Firma: siempre al pie de la última página.
  const sy = 110;
  if (y < sy + 40) {
    page = pdf.addPage([W, H]);
  }
  if (i.signature) {
    try {
      const img = await pdf.embedPng(i.signature);
      const s = Math.min(60 / img.height, 160 / img.width);
      page.drawImage(img, { x: W - MX - 170, y: sy - 4, width: img.width * s, height: img.height * s });
    } catch {
      /* línea sola */
    }
  }
  page.drawLine({ start: { x: W - MX - 180, y: sy - 8 }, end: { x: W - MX, y: sy - 8 }, thickness: 0.8, color: ink });
  const dn = winAnsiSafe(i.doctor);
  page.drawText(dn, { x: W - MX - font.widthOfTextAtSize(dn, 10.5) , y: sy - 22, size: 10.5, font: bold, color: ink });
  if (i.matricula) {
    const mt = winAnsiSafe(`Matrícula ${i.matricula}`);
    page.drawText(mt, { x: W - MX - font.widthOfTextAtSize(mt, 9.5), y: sy - 35, size: 9.5, font, color: muted });
  }
  return pdf.save();
}
