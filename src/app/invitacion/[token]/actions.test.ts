import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const consumeToken = vi.fn();
vi.mock("@/lib/identity/reset", () => ({ consumeToken: (...a: unknown[]) => consumeToken(...a) }));

import { setPassword } from "./actions";

const TOKEN = "A".repeat(43);
const PW = "Una-Clave-Nueva-123";

function form(password: string, confirm: string = password) {
  const f = new FormData();
  f.set("password", password);
  f.set("confirm", confirm);
  return f;
}

describe("setPassword (server action)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("OK: consume el token con la contraseña nueva", async () => {
    consumeToken.mockResolvedValue({ ok: true });
    await expect(setPassword(TOKEN, undefined, form(PW))).resolves.toEqual({ ok: true });
    expect(consumeToken).toHaveBeenCalledWith(TOKEN, PW);
  });

  it("campos vacíos", async () => {
    await expect(setPassword(TOKEN, undefined, form(""))).resolves.toEqual({ error: "Completá la contraseña en los dos campos." });
    expect(consumeToken).not.toHaveBeenCalled();
  });

  it("no coinciden: no gasta el token", async () => {
    await expect(setPassword(TOKEN, undefined, form(PW, PW + "x"))).resolves.toEqual({ error: "Las contraseñas no coinciden." });
    expect(consumeToken).not.toHaveBeenCalled();
  });

  it.each([
    ["invalido", "El enlace no es válido o ya se usó. Pedí uno nuevo."],
    ["vencido", "El enlace venció. Pedí uno nuevo."],
    ["password_corta", "La contraseña tiene que tener al menos 10 caracteres."],
    ["password_larga", "La contraseña puede tener hasta 72 caracteres."],
    ["error", "No pudimos guardar la contraseña. Probá de nuevo."],
  ])("%s → mensaje", async (code, msg) => {
    consumeToken.mockResolvedValue({ ok: false, error: code });
    await expect(setPassword(TOKEN, undefined, form(PW))).resolves.toEqual({ error: msg, expired: code === "invalido" || code === "vencido" });
  });

  it("si consumeToken lanza: error genérico y no loguea el token", async () => {
    consumeToken.mockRejectedValue(new Error(`boom ${TOKEN}`));
    await expect(setPassword(TOKEN, undefined, form(PW))).resolves.toEqual({
      error: "No pudimos guardar la contraseña. Probá de nuevo.",
      expired: false,
    });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(TOKEN);
  });
});
