import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const consumeToken = vi.fn();
vi.mock("@/lib/identity/reset", () => ({ consumeToken: (...a: unknown[]) => consumeToken(...a) }));

let platform = true;
vi.mock("@/lib/platform/auth", () => ({ isPlatformRequest: async () => platform }));

const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));

import { setPlatformPassword } from "./actions";

const TOKEN = "A".repeat(43);
const PW = "Una-Clave-Nueva-123";
const form = (password: string, confirm = password) => {
  const f = new FormData();
  f.set("password", password);
  f.set("confirm", confirm);
  return f;
};

describe("setPlatformPassword (/plataforma/invitacion/[token])", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    platform = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("en el host de plataforma: consume el token con la contraseña nueva", async () => {
    consumeToken.mockResolvedValue({ ok: true });
    await expect(setPlatformPassword(TOKEN, undefined, form(PW))).resolves.toEqual({ ok: true });
    expect(consumeToken).toHaveBeenCalledWith(TOKEN, PW);
  });

  it("fuera del host de plataforma (host de ONG o sin firma): 404 sin tocar el token", async () => {
    platform = false;
    await expect(setPlatformPassword(TOKEN, undefined, form(PW))).rejects.toThrow("NOT_FOUND");
    expect(consumeToken).not.toHaveBeenCalled();
  });

  it("token de una ONG en la plataforma: consumeToken responde invalido → enlace no válido, pedir otro", async () => {
    consumeToken.mockResolvedValue({ ok: false, error: "invalido" });
    await expect(setPlatformPassword(TOKEN, undefined, form(PW))).resolves.toEqual({
      error: "El enlace no es válido o ya se usó. Pedí uno nuevo.",
      expired: true,
    });
  });

  it("contraseñas distintas: error sin consumir", async () => {
    await expect(setPlatformPassword(TOKEN, undefined, form(PW, "otra-cosa-123"))).resolves.toEqual({ error: "Las contraseñas no coinciden." });
    expect(consumeToken).not.toHaveBeenCalled();
  });

  it("si consumeToken lanza: error genérico y no loguea el token", async () => {
    consumeToken.mockRejectedValue(new Error(`boom ${TOKEN}`));
    const r = await setPlatformPassword(TOKEN, undefined, form(PW));
    expect(r).toMatchObject({ expired: true });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(TOKEN);
  });
});
