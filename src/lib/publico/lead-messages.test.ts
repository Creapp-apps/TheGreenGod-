import { describe, expect, it } from "vitest";
import { leadErrorMessage } from "./lead-messages";

describe("leadErrorMessage", () => {
  it("mapea cada código conocido", () => {
    expect(leadErrorMessage("datos_invalidos")).toMatch(/Revisá/);
    expect(leadErrorMessage("demasiados_intentos")).toMatch(/más tarde/);
    expect(leadErrorMessage("error")).toMatch(/salió mal/);
  });
  it("cae al mensaje genérico con código desconocido o ausente", () => {
    expect(leadErrorMessage("xyz")).toMatch(/salió mal/);
    expect(leadErrorMessage()).toMatch(/salió mal/);
    expect(leadErrorMessage("constructor")).toMatch(/salió mal/);
    expect(leadErrorMessage("toString")).toMatch(/salió mal/);
  });
});
