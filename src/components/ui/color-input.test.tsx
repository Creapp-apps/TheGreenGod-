import { describe, expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ColorInput, DEFAULT_SWATCHES, generateFinalColor, isHex6, normalizeHex, splitColor } from "./color-input";

describe("helpers de color", () => {
  test("validación y normalización", () => {
    expect(isHex6("#AbCdEf")).toBe(true);
    expect(isHex6("#abc")).toBe(false);
    expect(normalizeHex("166534")).toBe("#166534");
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("#16653480")).toBe("#166534");
    expect(normalizeHex("#zzzzzz")).toBeNull();
    expect(normalizeHex("")).toBeNull();
  });
  test("opacidad: 100 deja #rrggbb, menos agrega alfa", () => {
    expect(generateFinalColor("#166534", 100)).toBe("#166534");
    expect(generateFinalColor("#166534", 50)).toBe("#16653480");
    expect(generateFinalColor("#166534", 0)).toBe("#16653400");
    expect(splitColor("#16653480")).toEqual({ hex: "#166534", opacity: 50 });
    expect(splitColor("#166534")).toEqual({ hex: "#166534", opacity: 100 });
  });
  test("muestras por defecto: todas válidas", () => {
    expect(DEFAULT_SWATCHES.every(isHex6)).toBe(true);
  });
});

describe("ColorInput", () => {
  test("cerrado: solo el botón, con aria y campo oculto", () => {
    const html = renderToStaticMarkup(<ColorInput value="#166534" name="color" label="Acento" />);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('<input type="hidden" name="color" value="#166534"/>');
    expect(html).not.toContain('role="dialog"');
  });
  test("abierto: hex en mayúsculas, copiar, 6 columnas y marca en la elegida", () => {
    const html = renderToStaticMarkup(<ColorInput defaultOpen value="#166534" swatches={["#166534", "#ffffff"]} label="Acento" />);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('value="#166534"'.toUpperCase().replace("VALUE", "value"));
    expect(html).toContain("grid-cols-6");
    expect(html).toContain('aria-label="Copiar código"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toContain('type="range"');
  });
  test("opacidad opcional", () => {
    const html = renderToStaticMarkup(<ColorInput defaultOpen showOpacity value="#16653480" name="c" />);
    expect(html).toContain('type="range"');
    expect(html).toContain('value="#16653480"');
    expect(html).toContain("50%");
  });
});
