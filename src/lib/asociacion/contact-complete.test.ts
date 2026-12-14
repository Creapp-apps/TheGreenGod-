import { describe, expect, test } from "vitest";
import { contactCompletion } from "./contact-complete";

const firmado = { display: "Oscar Sebastian Veron", email: "veronsebastian042@gmail.com", phone: "5491126739723" };

describe("contactCompletion", () => {
  test("contacto del chat sin email y con nombre parcial: se completa email y nombre", () => {
    expect(contactCompletion({ display_name: "Sebastian Veron", email: null, phone: "5491126739723" }, firmado)).toEqual({
      display_name: "Oscar Sebastian Veron",
      email: "veronsebastian042@gmail.com",
    });
  });
  test("nombre genérico del chat se reemplaza", () => {
    expect(contactCompletion({ display_name: "Contacto", email: "a@b.com", phone: "1" }, firmado)).toEqual({ display_name: "Oscar Sebastian Veron" });
  });
  test("no pisa un email ni un teléfono ya cargados", () => {
    expect(contactCompletion({ display_name: "Oscar Sebastian Veron", email: "otro@x.com", phone: "999" }, firmado)).toEqual({});
  });
  test("no pisa un nombre distinto (otra persona con el mismo teléfono)", () => {
    expect(contactCompletion({ display_name: "María Gómez", email: "m@x.com", phone: "1" }, firmado)).toEqual({});
  });
  test("ignora tildes y mayúsculas al comparar nombres", () => {
    expect(contactCompletion({ display_name: "SEBASTIÁN veron", email: "a@b.com", phone: "1" }, { ...firmado, display: "Oscar Sebastián Veron" })).toEqual({ display_name: "Oscar Sebastián Veron" });
  });
  test("completa el teléfono si el contacto no lo tenía", () => {
    expect(contactCompletion({ display_name: "Oscar Sebastian Veron", email: "a@b.com", phone: null }, firmado)).toEqual({ phone: "5491126739723" });
  });
});
