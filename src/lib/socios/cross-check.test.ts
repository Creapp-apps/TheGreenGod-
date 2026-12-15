import { describe, expect, it } from "vitest";
import { crossCheck } from "./cross-check";

const form = { first_name: "Oscar Sebastian", last_name: "Veron", dni: "43861563", province: "Buenos Aires", birth_date: "2001-10-23",
  legajo: { tramite: "506900", emision: "2026-12-12", vencimiento: "2029-12-12", plantas_cantidad: "9", modalidad: "autocultivo", calle: "cabildo", altura: "430", localidad: "el jaguel, esteban echeverria", cp: "1805" } };
const cred = { nombre: "Oscar Sebastian VERON", dni: "43861563", calle: "Cabildo", altura: "430", localidad: "Esteban Echeverría / EL JAGÜEL", provincia: "Buenos Aires", cp: "1805", tramite: "506900", emision: "2026-12-12", vencimiento: "2029-12-12", plantas: "9", modalidad: "autocultivo" };
const T = "2026-12-15";

describe("cruce de datos", () => {
  it("todo coincide: sin alertas", () => {
    expect(crossCheck(form, { credencial: cred, consentimiento: { nombre: "Veron, Oscar Sebastian", dni: "43.861.563" } }, T)).toEqual([]);
  });
  it("DNI distinto: alerta con el valor de cada fuente", () => {
    const c = crossCheck(form, { consentimiento: { dni: "43861568" } }, T);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ field: "dni", severity: "alerta" });
    expect(c[0].values.map((v) => v.value)).toEqual(["43861563", "43861568"]);
    expect(c[0].values[1].apply).toBe("dni");
  });
  it("nombre parcial es duda; otro nombre es alerta", () => {
    expect(crossCheck(form, { credencial: { nombre: "Oscar VERON" } }, T)[0].severity).toBe("duda");
    expect(crossCheck(form, { credencial: { nombre: "Juan Perez" } }, T)[0].severity).toBe("alerta");
  });
  it("credencial y consentimiento se contrastan con el legajo", () => {
    const c = crossCheck({ ...form, dni: "" }, { credencial: { dni: "111111111" }, consentimiento: { dni: "222222222" } }, T);
    expect(c.some((x) => x.field === "dni")).toBe(true);
  });
  it("trámite y fechas distintos", () => {
    const c = crossCheck(form, { credencial: { tramite: "506901", vencimiento: "2029-12-13" } }, T);
    expect(c.map((x) => x.field)).toEqual(expect.arrayContaining(["tramite", "vencimiento"]));
  });
  it("coherencia interna: vencida y sin 3 años", () => {
    const c = crossCheck({ ...form, legajo: { emision: "2020-01-01", vencimiento: "2022-01-01" } }, {}, T);
    expect(c.map((x) => x.message)).toEqual(expect.arrayContaining(["La credencial figura vencida.", "El vencimiento no cae a 3 años de la emisión, que es lo habitual."]));
  });
  it("menor de edad: duda", () => {
    expect(crossCheck({ ...form, birth_date: "2015-01-01" }, {}, T)[0]).toMatchObject({ field: "birth_date", severity: "duda" });
  });
});
