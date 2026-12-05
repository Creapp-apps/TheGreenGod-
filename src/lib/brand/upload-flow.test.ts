import { describe, expect, test, vi } from "vitest";
import { CompressError } from "./compress-image";
import { MIN_MODAL_MS, runLogoUpload } from "./upload-flow";

const f = new File([new Uint8Array(3)], "a.png", { type: "image/png" });
const mk = (over: Partial<Parameters<typeof runLogoUpload>[2]> = {}) => {
  let t = 0;
  const phases: [string, string | undefined][] = [];
  const sleep = vi.fn(async (ms: number) => void (t += ms));
  return {
    phases,
    sleep,
    deps: {
      compress: async (x: File) => x,
      upload: async () => ({ ok: true as const, url: "u" }),
      onPhase: (p: string, m?: string) => void phases.push([p, m]),
      now: () => t,
      sleep,
      ...over,
    } as Parameters<typeof runLogoUpload>[2],
  };
};

describe("runLogoUpload", () => {
  test("preparing → uploading → done, y espera el mínimo para no parpadear", async () => {
    const m = mk();
    expect(await runLogoUpload("mark", f, m.deps)).toEqual({ ok: true, url: "u" });
    expect(m.phases.map((p) => p[0])).toEqual(["preparing", "uploading", "done"]);
    expect(m.sleep).toHaveBeenCalledWith(MIN_MODAL_MS);
  });

  test("error de compresión: mensaje amigable y no sube", async () => {
    const upload = vi.fn();
    const m = mk({ compress: async () => Promise.reject(new CompressError("tipo")), upload });
    const res = await runLogoUpload("mark", f, m.deps);
    expect(res.ok).toBe(false);
    expect(upload).not.toHaveBeenCalled();
    expect(m.phases.at(-1)).toEqual(["error", expect.stringContaining("PNG, JPG o WebP")]);
  });

  test("error del servidor y excepción de red terminan en error", async () => {
    const a = mk({ upload: async () => ({ ok: false as const, message: "Nope" }) });
    await runLogoUpload("mark", f, a.deps);
    expect(a.phases.at(-1)).toEqual(["error", "Nope"]);
    const b = mk({ upload: async () => Promise.reject(new Error("net")) });
    await runLogoUpload("mark", f, b.deps);
    expect(b.phases.at(-1)).toEqual(["error", "No pudimos subir el logo. Probá de nuevo."]);
  });
});
