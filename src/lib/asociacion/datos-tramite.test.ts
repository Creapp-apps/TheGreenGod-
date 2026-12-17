import { describe, expect, it } from "vitest";
import { describeDraft } from "./datos-tramite";

const draft = {
  nombre: "Gabriela", apellido: "Pérez", fecha_nacimiento: "1990-01-31", edad: "36", dni: "12345678", email: "g@x.com", telefono: "1167497341",
};

describe("describeDraft", () => {
  it("lista en el orden del flujo lo cargado y marca lo que falta", () => {
    const d = describeDraft(draft, "instagram");
    expect(d.filas.slice(0, 3)).toMatchObject([
      { label: "Nombre y apellido", value: "Gabriela Pérez", paso: "a_nombre", edit: "Gabriela Pérez" },
      { label: "Fecha de nacimiento", value: "31/01/1990 (36 años)", paso: "a_nacimiento", edit: "31/01/1990" },
      { label: "DNI", value: "12345678", paso: "a_dni", edit: "12345678" },
    ]);
    expect(d.filas.find((f) => f.label === "Código de vinculación")?.value).toBeNull();
    expect(d.completos).toBe(5);
    expect(d.total).toBe(9);
    expect(d.texto).toContain("Código de vinculación: — falta —");
    expect(d.texto).toContain("DNI: 12345678");
  });
  it("ya no se piden profesional, matrícula ni diagnóstico (salen del consentimiento, como en la web)", () => {
    const labels = describeDraft({}, "instagram").filas.map((f) => f.label);
    expect(labels).not.toContain("Diagnóstico");
    expect(labels).not.toContain("Médico/a tratante");
  });
  it("en WhatsApp el teléfono sale del chat: se muestra pero no cuenta como paso que falte", () => {
    const d = describeDraft(draft, "whatsapp");
    expect(d.filas.filter((f) => f.label === "Teléfono")).toMatchObject([{ label: "Teléfono", value: "1167497341", paso: "a_telefono" }]);
    expect(d.total).toBe(9);
    expect(describeDraft({ nombre: "A", apellido: "B" }, "whatsapp").filas.some((f) => f.label === "Teléfono")).toBe(false);
  });
  it("nombre sin apellido y valores en blanco cuentan como faltantes", () => {
    const d = describeDraft({ nombre: "Ana", dni: "  " }, "instagram");
    expect(d.filas[0].value).toBeNull();
    expect(d.filas.find((f) => f.label === "DNI")?.value).toBeNull();
  });
});
