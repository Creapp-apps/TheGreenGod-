import { describe, expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FileUploadCard, formatFileSize, matchesAccept, type UploadedFile } from "./file-upload-card";

const mk = (over: Partial<UploadedFile> & { name?: string; size?: number }): UploadedFile => {
  const { name = "logo.png", size = 2048, ...rest } = over;
  return { id: "1", file: new File([new Uint8Array(size)], name, { type: "image/png" }), progress: 0, status: "uploading", ...rest };
};
const base = { onFilesChange: () => {}, onFileRemove: () => {} };
const render = (p: Partial<React.ComponentProps<typeof FileUploadCard>> = {}) => renderToStaticMarkup(<FileUploadCard files={[]} {...base} {...p} />);

describe("FileUploadCard", () => {
  test("vacío: textos en es-AR, zona de carga y entrada de archivo única por defecto", () => {
    const html = render();
    expect(html).toContain("Elegí un archivo o arrastralo acá.");
    expect(html).toContain("Examinar archivo");
    expect(html).toContain('type="file"');
    expect(html).not.toContain("multiple");
    expect(html).toContain("border-dashed");
    expect(html).not.toContain("<li");
  });

  test("props: encabezado, accept, multiple, hint y cierre", () => {
    const html = render({ title: "Documento", description: "Subí el PDF", accept: "application/pdf", multiple: true, maxFiles: 3, hint: "PDF, hasta 10 MB.", onClose: () => {} });
    expect(html).toContain("Documento");
    expect(html).toContain("Subí el PDF");
    expect(html).toContain('accept="application/pdf"');
    expect(html).toContain("multiple");
    expect(html).toContain("PDF, hasta 10 MB.");
    expect(html).toContain('aria-label="Cerrar"');
  });

  test("subiendo: barra de progreso, tamaño parcial y mensaje propio", () => {
    const html = render({ files: [mk({ progress: 50, size: 2048, message: "Comprimiendo peso…" })] });
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="50"');
    expect(html).toContain("Comprimiendo peso…");
    expect(html).toContain("1,0 KB de 2,0 KB");
    expect(html).toContain("PNG");
    expect(html).toContain('aria-label="Quitar logo.png"');
  });

  test("listo y con error: sin barra; el error muestra su motivo", () => {
    const ok = render({ files: [mk({ status: "completed", progress: 100 })] });
    expect(ok).toContain("Listo");
    expect(ok).not.toContain("progressbar");
    const bad = render({ files: [mk({ status: "error", errorMessage: "Pesa demasiado." })] });
    expect(bad).toContain("Pesa demasiado.");
    expect(bad).toContain('data-status="error"');
    expect(bad).not.toContain("progressbar");
    expect(bad).toContain('aria-live="polite"');
  });

  test("etiquetas sobrescribibles", () => {
    const html = render({ dropLabel: "Soltá acá", browseLabel: "Buscar", labels: { completed: "Adjunto" }, files: [mk({ status: "completed" })] });
    expect(html).toContain("Soltá acá");
    expect(html).toContain("Buscar");
    expect(html).toContain("Adjunto");
  });

  test("compacta y deshabilitada", () => {
    const c = render({ compact: true });
    expect(c).toContain('data-compact="true"');
    const d = render({ disabled: true });
    expect(d).toContain("disabled");
    expect(d).toContain('aria-disabled="true"');
    expect(d).toContain("cursor-not-allowed");
  });
});

describe("helpers", () => {
  test("formatFileSize", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1,5 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5,0 MB");
  });
  test("matchesAccept: MIME, comodín y extensión", () => {
    expect(matchesAccept({ name: "a.pdf", type: "application/pdf" }, "application/pdf,image/png")).toBe(true);
    expect(matchesAccept({ name: "a.gif", type: "image/gif" }, "image/png")).toBe(false);
    expect(matchesAccept({ name: "a.gif", type: "image/gif" }, "image/*")).toBe(true);
    expect(matchesAccept({ name: "A.PDF", type: "" }, ".pdf")).toBe(true);
    expect(matchesAccept({ name: "a", type: "x/y" })).toBe(true);
  });
});
