import { describe, expect, it } from "vitest";
import { crossCheck } from "./cross-check";

const form = { first_name: "Oscar Sebastian", last_name: "Veron", dni: "43861563", province: "Buenos Aires", birth_date: "2001-10-23",
  legajo: { tramite: "506900", emision: "2026-12-12", vencimiento: "2029-12-12", plantas_cantidad: "9", modalidad: "autocultivo", calle: "cabildo", altura: "430", localidad: "el jaguel, esteban echeverria", cp: "1805" } };
const cred = { nombre: "Oscar Sebastian VERON", dni: "43861563", calle: "Cabildo", altura: "430", localidad: "Esteban Echeverría / EL JAGÜEL", provincia: "Buenos Aires", cp: "1805", tramite: "506900", emision: "2026-12-12", vencimiento: "2029-12-12", plantas: "9", modalidad: "autocultivo" };
const T = "2026-12-15";

describe("cruce de datos", () => {
  it("todo coincide: sin alertas", () => {
    expect(crossCheck(form, { credencial: { datos: cred }, consentimiento: { datos: { nombre: "Veron, Oscar Sebastian", dni: "43.861.563" } } }, T)).toEqual([]);
  });
  it("DNI distinto: alerta con el valor de cada fuente", () => {
    const c = crossCheck(form, { consentimiento: { datos: { dni: "43861568" } } }, T);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ field: "dni", severity: "alerta" });
    expect(c[0].values.map((v) => v.value)).toEqual(["43861563", "43861568"]);
    expect(c[0].values[1].apply).toBe("dni");
  });
  it("nombre parcial es duda; otro nombre es alerta", () => {
    expect(crossCheck(form, { credencial: { datos: { nombre: "Oscar VERON" } } }, T)[0].severity).toBe("duda");
    expect(crossCheck(form, { credencial: { datos: { nombre: "Juan Perez" } } }, T)[0].severity).toBe("alerta");
  });
  it("credencial y consentimiento se contrastan con el legajo", () => {
    const c = crossCheck({ ...form, dni: "" }, { credencial: { datos: { dni: "111111111" } }, consentimiento: { datos: { dni: "222222222" } } }, T);
    expect(c.some((x) => x.field === "dni")).toBe(true);
  });
  it("trámite y fechas distintos", () => {
    const c = crossCheck(form, { credencial: { datos: { tramite: "506901", vencimiento: "2029-12-13" } } }, T);
    expect(c.map((x) => x.field)).toEqual(expect.arrayContaining(["tramite", "vencimiento"]));
  });
  it("coherencia interna: vencida y sin 3 años", () => {
    const c = crossCheck({ ...form, legajo: { emision: "2020-01-01", vencimiento: "2022-01-01" } }, {}, T);
    expect(c.map((x) => x.message)).toEqual(expect.arrayContaining(["La credencial figura vencida.", "El vencimiento no cae a 3 años de la emisión, que es lo habitual."]));
  });
  it("fecha que difiere un solo día: avisa que es probable error de tipeo", () => {
    const uno = crossCheck({ ...form, birth_date: "1982-07-29" }, { dni: { datos: { nacimiento: "1982-07-28" } } }, T);
    expect(uno).toHaveLength(1);
    expect(uno[0].message).toContain("un solo día");
    const dos = crossCheck({ ...form, birth_date: "1982-07-30" }, { dni: { datos: { nacimiento: "1982-07-28" } } }, T);
    expect(dos[0].message).not.toContain("un solo día");
  });
  it("menor de edad: duda", () => {
    expect(crossCheck({ ...form, birth_date: "2015-01-01" }, {}, T)[0]).toMatchObject({ field: "birth_date", severity: "duda" });
  });
  it("DNI: nacimiento, sexo y domicilio distinto; el nombre se aplica separado", () => {
    const dni = { datos: { nombre: "OSCAR SEBASTIAN VERON", apellido: "VERON", nombres: "OSCAR SEBASTIAN", nacimiento: "2001-10-24", sexo: "F", calle: "Parente", altura: "460" }, alertas: [{ id: "dni|calidad-mala", field: "dni_doc", label: "DNI (foto)", severity: "alerta" as const, message: "mala", step: "personales" as const, values: [] }] };
    const c = crossCheck(form, { dni }, T);
    expect(c.map((x) => x.field)).toEqual(expect.arrayContaining(["nacimiento", "dni_doc", "domicilio"]));
    expect(c.find((x) => x.field === "domicilio")).toMatchObject({ severity: "info", message: "Domicilio real distinto del domicilio de cultivo." });
    expect(c.some((x) => x.field === "sexo")).toBe(false); // el legajo no tiene sexo cargado: no hay con qué cruzar
    expect(c.find((x) => x.field === "nacimiento")?.values[1]).toMatchObject({ value: "24/10/2001", apply: "birth_date", raw: "2001-10-24" });
  });
  it("DNI contra credencial cuando el legajo no tiene el dato", () => {
    const c = crossCheck({ ...form, dni: "" }, { dni: { datos: { dni: "43861563" } }, credencial: { datos: { dni: "43861569" } } }, T);
    expect(c.some((x) => x.field === "dni")).toBe(true);
  });
});
