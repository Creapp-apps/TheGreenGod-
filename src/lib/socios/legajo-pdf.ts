// «Legajo de paciente»: carátula + ficha completa + control de documentos + firmas, con la marca de la ONG.
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import { hexToRgb, wrap } from "@/lib/asociacion/ficha-pdf";
import { sniffImageType } from "@/lib/brand/assets";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import { fmtIso, legajoSections, type Legajo, type LegajoMemberData } from "./legajo";

export type LegajoPdfInput = {
  brandName: string;
  primary: string;
  logo: Uint8Array | null;
  issuedOn: string; // dd/mm/aaaa
  member: LegajoMemberData;
  legajo: Legajo;
  checklist: { label: string; done: boolean }[];
};

const W = 595.28;
const H = 841.89;
const MX = 56;
const LABEL_W = 170;

export async function buildLegajoPdf(i: LegajoPdfInput): Promise<Uint8Array> {
  const brand = winAnsiSafe(sanitizeMetaText(i.brandName, 80) || "MiONG");
  const pdf = await PDFDocument.create();
  const nombre = `${i.member.first_name} ${i.member.last_name}`.trim();
  pdf.setTitle(`Legajo de paciente - ${winAnsiSafe(nombre)}`);
  pdf.setAuthor(brand);
  pdf.setProducer("MiONG");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = hexToRgb(i.primary);
  const ink = rgb(0.1, 0.12, 0.11);
  const muted = rgb(0.4, 0.43, 0.41);
  const line = rgb(0.85, 0.87, 0.86);
  const soft = rgb(0.96, 0.97, 0.96);
  const centered = (page: PDFPage, text: string, y: number, size: number, f = font, color = ink) =>
    page.drawText(text, { x: (W - f.widthOfTextAtSize(text, size)) / 2, y, size, font: f, color });

  let logoImg: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  if (i.logo) {
    const kind = sniffImageType(i.logo);
    try {
      logoImg = kind === "image/png" ? await pdf.embedPng(i.logo) : kind === "image/jpeg" ? await pdf.embedJpg(i.logo) : null;
    } catch {
      logoImg = null;
    }
  }

  // ------------------------------------------------------------ carátula
  const cover = pdf.addPage([W, H]);
  cover.drawRectangle({ x: 0, y: H - 22, width: W, height: 22, color: accent });
  cover.drawRectangle({ x: 0, y: 0, width: W, height: 10, color: accent });
  let y = H - 120;
  if (logoImg) {
    const s = Math.min(90 / logoImg.height, 220 / logoImg.width, 1.5);
    cover.drawImage(logoImg, { x: (W - logoImg.width * s) / 2, y: y - logoImg.height * s + 30, width: logoImg.width * s, height: logoImg.height * s });
    y -= logoImg.height * s + 10;
  }
  centered(cover, brand.toUpperCase(), y - 10, 13, bold, muted);
  y -= 90;
  centered(cover, "LEGAJO DE PACIENTE", y, 30, bold, accent);
  y -= 16;
  cover.drawLine({ start: { x: W / 2 - 70, y }, end: { x: W / 2 + 70, y }, thickness: 1.5, color: accent });
  y -= 52;
  const nameLines = wrap(winAnsiSafe(`${i.member.last_name}, ${i.member.first_name}`), bold, 24, W - MX * 2);
  for (const l of nameLines.slice(0, 2)) {
    centered(cover, l, y, 24, bold);
    y -= 30;
  }
  centered(cover, `DNI ${winAnsiSafe(i.member.dni)}`, y - 4, 13, font, muted);
  y -= 52;

  const l = i.legajo;
  const vigencia = fmtIso(l.vencimiento);
  const datos: [string, string | null][] = [
    ["N° de legajo", l.numero ?? null],
    ["N° de trámite REPROCANN", l.tramite ?? null],
    ["Vigente hasta", vigencia],
    ["Fecha de alta", fmtIso(i.member.joined_at)],
    ["Médico tratante", l.medico ?? null],
  ];
  const boxH = datos.length * 26 + 24;
  cover.drawRectangle({ x: MX + 20, y: y - boxH + 14, width: W - (MX + 20) * 2, height: boxH, color: soft, borderColor: line, borderWidth: 0.8 });
  let by = y - 14;
  for (const [k, v] of datos) {
    cover.drawText(winAnsiSafe(k), { x: MX + 40, y: by, size: 10, font, color: muted });
    cover.drawText(winAnsiSafe(v ?? "—"), { x: MX + 40 + 170, y: by, size: 12, font: v ? bold : font, color: v ? ink : muted });
    by -= 26;
  }
  centered(cover, `Emitido el ${winAnsiSafe(i.issuedOn)}`, 70, 9, font, muted);
  centered(cover, "Documento confidencial: contiene datos personales y de salud. Uso interno de la asociación.", 54, 8, font, muted);

  // ------------------------------------------------------------ contenido
  let page: PDFPage = pdf.addPage([W, H]);
  const header = async () => {
    page.drawRectangle({ x: 0, y: H - 14, width: W, height: 14, color: accent });
    let hy = H - 50;
    if (logoImg) {
      const s = Math.min(34 / logoImg.height, 110 / logoImg.width, 1);
      page.drawImage(logoImg, { x: MX, y: hy - logoImg.height * s + 12, width: logoImg.width * s, height: logoImg.height * s });
    }
    const right = `Legajo de ${winAnsiSafe(nombre)}`;
    page.drawText(right, { x: W - MX - bold.widthOfTextAtSize(right, 10), y: hy, size: 10, font: bold, color: ink });
    hy -= 13;
    page.drawText(brand, { x: W - MX - font.widthOfTextAtSize(brand, 9), y: hy, size: 9, font, color: muted });
    return hy - 34;
  };
  y = await header();
  const nueva = async () => {
    page = pdf.addPage([W, H]);
    y = await header();
  };
  const titulo = async (t: string) => {
    if (y < 150) await nueva();
    page.drawText(winAnsiSafe(t).toUpperCase(), { x: MX, y, size: 9.5, font: bold, color: accent });
    y -= 8;
    page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.5, color: line });
    y -= 16;
  };

  for (const sec of legajoSections(i.member, i.legajo)) {
    await titulo(sec.titulo);
    for (const f of sec.filas) {
      const lines = wrap(winAnsiSafe(f.value ?? "—"), font, 10.5, W - MX * 2 - LABEL_W);
      const h = Math.max(lines.length, 1) * 14;
      if (y - h < 80) await nueva();
      page.drawText(winAnsiSafe(f.label), { x: MX, y, size: 9.5, font, color: muted });
      lines.forEach((t, n) => page.drawText(t, { x: MX + LABEL_W, y: y - n * 14, size: 10.5, font: f.value ? bold : font, color: f.value ? ink : muted }));
      y -= h + 6;
    }
    y -= 12;
  }

  await titulo("Control del legajo");
  for (const c of i.checklist) {
    if (y < 90) await nueva();
    page.drawRectangle({ x: MX, y: y - 2, width: 10, height: 10, borderColor: muted, borderWidth: 0.8, color: c.done ? accent : undefined });
    page.drawText(winAnsiSafe(c.label), { x: MX + 20, y, size: 10.5, font, color: ink });
    const tag = c.done ? "Agregado" : "Falta";
    page.drawText(tag, { x: W - MX - bold.widthOfTextAtSize(tag, 10), y, size: 10, font: bold, color: c.done ? accent : rgb(0.75, 0.4, 0.1) });
    y -= 20;
  }

  if (y < 200) await nueva();
  y -= 50;
  const half = (W - MX * 2 - 40) / 2;
  for (const [n, who] of [["Presidente", 0], ["Tesorero", 1]] as const) {
    const x = MX + who * (half + 40);
    page.drawLine({ start: { x, y }, end: { x: x + half, y }, thickness: 0.8, color: ink });
    page.drawText(`Firma y aclaración - ${n}`, { x, y: y - 14, size: 9, font, color: muted });
  }
  y -= 54;
  page.drawText("Fecha: ____ / ____ / ________", { x: MX, y, size: 10, font, color: muted });

  const pages = pdf.getPages();
  pages.slice(1).forEach((pg, n) => {
    pg.drawText("Documento confidencial: contiene datos personales y de salud. Uso interno de la asociación.", { x: MX, y: 38, size: 7.5, font, color: muted });
    pg.drawText(`${n + 2}/${pages.length}`, { x: W - MX - 20, y: 38, size: 7.5, font, color: muted });
  });
  return pdf.save();
}

/** «Nombre Apellido - Legajo de Paciente» (sin caracteres que los sistemas de archivos rechazan). */
export function legajoFileBase(first: string, last: string): string {
  const who = `${first} ${last}`.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  return `${who ? `${who} - ` : ""}Legajo de Paciente`;
}
