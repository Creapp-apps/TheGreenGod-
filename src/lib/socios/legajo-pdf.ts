// «Legajo de paciente»: carátula + ficha completa + control de documentos + firmas, con la marca de la ONG.
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { winAnsiSafe } from "@/lib/asociacion/declaracion-pdf";
import { hexToRgb, wrap } from "@/lib/asociacion/ficha-pdf";
import { sniffImageType } from "@/lib/brand/assets";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import { drawFitted, jpegOrientation } from "./pdf-image";
import { fmtIso, fullName, legajoSections, type Legajo, type LegajoMemberData } from "./legajo";

export type LegajoPdfInput = {
  brandName: string;
  primary: string;
  logo: Uint8Array | null;
  issuedOn: string; // dd/mm/aaaa
  member: LegajoMemberData;
  legajo: Legajo;
  /** Dirección de cultivo de la ONG (para dar por cumplido el cultivo cuando la credencial ya la trae). */
  cultivoOng?: string | null;
  checklist: { label: string; done: boolean }[];
  /** Foto del legajo (recortada del DNI): avatar de la carátula. */
  photo?: { bytes: Uint8Array } | null;
  /** Documentos que se anexan al final: DNI, credencial REPROCANN y consentimiento firmado. */
  docs?: LegajoPdfDoc[];
  /** La declaración jurada firmada es obligatoria: si falta, el legajo lo dice en una hoja propia. */
  djPendiente?: boolean;
};
export type LegajoPdfDoc = { kind: string; label: string; mime: string; bytes: Uint8Array };

/** Orden y agrupación de los anexos: el DNI y la credencial comparten hoja (frente y dorso). */
const ANEXOS: { title: string; kinds: string[] }[] = [
  { title: "Declaración jurada firmada", kinds: ["dj"] },
  { title: "Nota de solicitud de membresía firmada", kinds: ["solicitud"] },
  { title: "DNI del paciente", kinds: ["dni_frente", "dni_dorso"] },
  { title: "Credencial REPROCANN", kinds: ["credencial", "credencial_dorso"] },
  { title: "Consentimiento bilateral informado firmado", kinds: ["consent_reprocann"] },
];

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
  const photo = await embedImage(pdf, i.photo?.bytes);
  let y = photo ? H - 96 : H - 120;
  if (logoImg) {
    const s = Math.min((photo ? 60 : 90) / logoImg.height, 220 / logoImg.width, 1.5);
    cover.drawImage(logoImg, { x: (W - logoImg.width * s) / 2, y: y - logoImg.height * s + 30, width: logoImg.width * s, height: logoImg.height * s });
    y -= logoImg.height * s + 10;
  }
  centered(cover, brand.toUpperCase(), y - 10, 13, bold, muted);
  y -= photo ? 56 : 90;
  centered(cover, "LEGAJO DE PACIENTE", y, 30, bold, accent);
  y -= 16;
  cover.drawLine({ start: { x: W / 2 - 70, y }, end: { x: W / 2 + 70, y }, thickness: 1.5, color: accent });
  y -= 52;
  if (photo) {
    // Avatar del paciente (foto del DNI), con marco.
    const fw = 100;
    const fh = 125;
    const fy = y - fh + 22;
    cover.drawRectangle({ x: (W - fw) / 2 - 3, y: fy - 3, width: fw + 6, height: fh + 6, color: rgb(1, 1, 1), borderColor: accent, borderWidth: 1.5 });
    drawFitted(cover, photo.img, photo.orientation, { x: (W - fw) / 2, y: fy, w: fw, h: fh });
    y = fy - 34;
  }
  const nameLines = wrap(winAnsiSafe(fullName(i.member)), bold, 24, W - MX * 2);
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

  // Cada fila parte su rótulo y su valor en líneas (el rótulo largo no se pisa con el valor) y la sección entera viaja junta:
  // si no entra en lo que queda de la hoja, arranca en la siguiente, así no se corta a la mitad.
  const filaLineas = (f: { label: string; value: string | null }) => ({
    label: wrap(winAnsiSafe(f.label), font, 9.5, LABEL_W - 12),
    value: wrap(winAnsiSafe(f.value ?? "—"), font, 10.5, W - MX * 2 - LABEL_W),
  });
  const altoFila = (l: { label: string[]; value: string[] }) => Math.max(l.label.length, l.value.length, 1) * 14 + 6;
  const ALTO_UTIL = H - 90 - 80;
  for (const sec of legajoSections(i.member, i.legajo, i.cultivoOng)) {
    const filas = sec.filas.map((f) => ({ f, l: filaLineas(f) }));
    const altoSeccion = 24 + filas.reduce((a, x) => a + altoFila(x.l), 0) + 12;
    if (altoSeccion <= ALTO_UTIL && y - altoSeccion < 80) await nueva();
    await titulo(sec.titulo);
    for (const { f, l } of filas) {
      const h = altoFila(l) - 6;
      if (y - h < 80) await nueva();
      l.label.forEach((t, n) => page.drawText(t, { x: MX, y: y - n * 14, size: 9.5, font, color: muted }));
      l.value.forEach((t, n) => page.drawText(t, { x: MX + LABEL_W, y: y - n * 14, size: 10.5, font: f.value ? bold : font, color: f.value ? ink : muted }));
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

  // ------------------------------------------------------------ anexos: DNI, credencial y consentimiento firmado
  const docs = i.docs ?? [];
  for (const group of ANEXOS) {
    const items = group.kinds.map((k) => docs.find((d) => d.kind === k)).filter((d): d is LegajoPdfDoc => Boolean(d));
    if (items.length === 0) continue;
    const pdfs = items.filter((d) => d.mime === "application/pdf");
    const imgs = items.filter((d) => d.mime !== "application/pdf");
    if (imgs.length) {
      page = pdf.addPage([W, H]);
      y = await header();
      page.drawText(winAnsiSafe(group.title).toUpperCase(), { x: MX, y, size: 9.5, font: bold, color: accent });
      y -= 8;
      page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.5, color: line });
      y -= 14;
      const slot = Math.min(330, (y - 70 - 18 * imgs.length) / imgs.length);
      for (const d of imgs) {
        page.drawText(winAnsiSafe(d.label), { x: MX, y, size: 9, font, color: muted });
        y -= 8;
        const e = await embedImage(pdf, d.bytes);
        if (e) {
          drawFitted(page, e.img, e.orientation, { x: MX, y: y - slot, w: W - MX * 2, h: slot });
        } else {
          page.drawText("Formato de imagen no incluible en el PDF: está en los documentos del socio.", { x: MX, y: y - 20, size: 9, font, color: muted });
        }
        y -= slot + 10;
      }
    }
    for (const d of pdfs) {
      try {
        const src = await PDFDocument.load(d.bytes, { ignoreEncryption: true, updateMetadata: false });
        const copied = await pdf.copyPages(src, src.getPageIndices());
        copied.forEach((pg, n) => {
          pdf.addPage(pg);
          if (n === 0) pg.drawText(winAnsiSafe(`${group.title} - copia incluida en el legajo`), { x: MX, y: pg.getHeight() - 16, size: 7.5, font, color: muted });
        });
      } catch {
        const pg = pdf.addPage([W, H]);
        pg.drawText(winAnsiSafe(`${group.title}: no se pudo incluir la copia. Está en los documentos del socio.`), { x: MX, y: H / 2, size: 10, font, color: muted });
      }
    }
  }

  if (i.djPendiente) {
    page = pdf.addPage([W, H]);
    y = await header();
    page.drawText(winAnsiSafe("DECLARACIÓN JURADA FIRMADA"), { x: MX, y, size: 9.5, font: bold, color: accent });
    y -= 8;
    page.drawLine({ start: { x: MX, y }, end: { x: W - MX, y }, thickness: 0.5, color: line });
    y -= 40;
    page.drawText("PENDIENTE", { x: MX, y, size: 22, font: bold, color: rgb(0.75, 0.4, 0.1) });
    y -= 26;
    for (const t of wrap("Este legajo no está completo: falta la declaración jurada firmada por el paciente, que es un documento obligatorio. Se anexa acá apenas esté firmada.", font, 11, W - MX * 2)) {
      page.drawText(t, { x: MX, y, size: 11, font, color: ink });
      y -= 16;
    }
  }

  const pages = pdf.getPages();
  pages.slice(1).forEach((pg, n) => {
    pg.drawText("Documento confidencial: contiene datos personales y de salud. Uso interno de la asociación.", { x: MX, y: 38, size: 7.5, font, color: muted });
    pg.drawText(`${n + 2}/${pages.length}`, { x: W - MX - 20, y: 38, size: 7.5, font, color: muted });
  });
  return pdf.save();
}

async function embedImage(pdf: PDFDocument, bytes?: Uint8Array | null): Promise<{ img: Awaited<ReturnType<PDFDocument["embedPng"]>>; orientation: number } | null> {
  if (!bytes) return null;
  const kind = sniffImageType(bytes);
  try {
    if (kind === "image/png") return { img: await pdf.embedPng(bytes), orientation: 1 };
    if (kind === "image/jpeg") return { img: await pdf.embedJpg(bytes), orientation: jpegOrientation(bytes) };
  } catch {
    return null;
  }
  return null; // WebP y otros: pdf-lib no los incluye
}

/** «Nombre Apellido - Legajo de Paciente» (sin caracteres que los sistemas de archivos rechazan). */
export function legajoFileBase(first: string, last: string): string {
  const who = `${first} ${last}`.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  return `${who ? `${who} - ` : ""}Legajo de Paciente`;
}
