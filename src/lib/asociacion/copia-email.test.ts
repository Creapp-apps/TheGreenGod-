import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const send = vi.fn();
vi.mock("@/lib/mail/mailer", () => ({ getMailer: () => ({ send }) }));
vi.mock("@/lib/brand/branding", () => ({
  getBrandingForDocument: async () => ({
    displayName: "ONG B", tagline: "Cerca tuyo", logoWordmarkUrl: "https://cdn.test/logo.png", logoMarkUrl: null,
    palette: { primary: "#112233", tint: "#eef2f6", ink: "#101820" },
  }),
}));
vi.mock("./declaracion-pdf", () => ({ buildDeclaracionPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])) }));

import { buildDeclaracionPdf } from "./declaracion-pdf";
import { enviarCopiaFirmada, type CopiaFirmada } from "./copia-email";

const copia: CopiaFirmada = { email: "ana@x.test", nombre: "Ana", texto: "t", firma: "data:image/png;base64,AA", firmadaAt: "2026-12-01T12:00:00Z", version: "v1", hash: "h" };

describe("enviarCopiaFirmada", () => {
  beforeEach(() => { send.mockReset(); send.mockResolvedValue({ ok: true }); });

  it("manda bienvenida con la marca de la ONG y el PDF adjunto", async () => {
    expect(await enviarCopiaFirmada("t1", copia)).toBe("sent");
    const m = send.mock.calls[0][0];
    expect(m.to).toBe("ana@x.test");
    expect(m.fromName).toBe("ONG B");
    expect(m.subject).toContain("Bienvenido/a a ONG B");
    expect(m.html).toContain("https://cdn.test/logo.png");
    expect(m.html).toContain("#112233");
    expect(m.attachments).toEqual([{ filename: "declaracion-jurada-firmada.pdf", content: new Uint8Array([37, 80, 68, 70]), contentType: "application/pdf" }]);
    expect(m.html).not.toContain(copia.texto + "</");
  });

  it("si falla el envío o el PDF devuelve failed y no lanza", async () => {
    send.mockResolvedValue({ ok: false });
    expect(await enviarCopiaFirmada("t1", copia)).toBe("failed");
    vi.mocked(buildDeclaracionPdf).mockRejectedValueOnce(new Error("x"));
    expect(await enviarCopiaFirmada("t1", copia)).toBe("failed");
  });
});
