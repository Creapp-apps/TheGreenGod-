import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } from "pdf-lib";

/** SOLO PARA TESTS: texto de los content streams de un PDF (cadenas de los operadores Tj/TJ) más el título del documento. */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const out: string[] = [doc.getTitle() ?? "", doc.getAuthor() ?? "", doc.getProducer() ?? ""];
  for (const page of doc.getPages()) {
    const contents = page.node.lookup(PDFName.of("Contents"));
    const streams: PDFStream[] = [];
    if (contents instanceof PDFStream) streams.push(contents);
    else if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        const s = contents.lookup(i);
        if (s instanceof PDFStream) streams.push(s);
      }
    }
    for (const s of streams) {
      const data = s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
      const src = Buffer.from(data).toString("latin1");
      for (const m of src.matchAll(/\(((?:\\.|[^\\()])*)\)\s*Tj|<([0-9a-fA-F]+)>\s*Tj/g)) {
        if (m[1] !== undefined) out.push(m[1].replace(/\\([\\()])/g, "$1"));
        else out.push(PDFHexString.of(m[2]).decodeText());
      }
    }
  }
  return out.join("\n");
}
