import { describe, expect, test } from "vitest";
import { contactCompletion, replacedEmail, replacedName } from "./contact-complete";

const firmado = { display: "Oscar Sebastian Veron", email: "veronsebastian042@gmail.com", phone: "5491126739723" };

describe("contactCompletion", () => {
  test("contacto del chat sin email y con nombre parcial: se completa email y nombre", () => {
    expect(contactCompletion({ display_name: "Sebastian Veron", email: null, phone: "5491126739723" }, firmado)).toEqual({
      display_name: "Oscar Sebastian Veron",
      email: "veronsebastian042@gmail.com",
    });
  });
  test("nombre genérico del chat se reemplaza", () => {
    expect(contactCompletion({ display_name: "Contacto", email: firmado.email, phone: firmado.phone }, firmado)).toEqual({ display_name: "Oscar Sebastian Veron" });
  });
  test("lo firmado pisa el email y el teléfono viejos (nunca se levantan datos de una carga anterior)", () => {
    expect(contactCompletion({ display_name: "Oscar Sebastian Veron", email: "asd@asd.com", phone: "999" }, firmado)).toEqual({
      email: "veronsebastian042@gmail.com",
      phone: "5491126739723",
    });
  });
  test("mismo email con otras mayúsculas no cuenta como cambio", () => {
    expect(contactCompletion({ display_name: "Oscar Sebastian Veron", email: "VeronSebastian042@Gmail.com", phone: "5491126739723" }, firmado)).toEqual({});
  });
  test("si el contacto ya es socio, sus datos no se pisan: solo se completa lo que falta (ni el nombre)", () => {
    expect(contactCompletion({ display_name: "Otro Nombre", email: "socio@x.com", phone: "1" }, firmado, { isMember: true })).toEqual({});
    expect(contactCompletion({ display_name: "Oscar Sebastian Veron", email: null, phone: null }, firmado, { isMember: true })).toEqual({
      email: "veronsebastian042@gmail.com",
      phone: "5491126739723",
    });
  });
  test("replacedEmail: avisa del email reemplazado, no de uno igual ni de un socio", () => {
    expect(replacedEmail({ display_name: null, email: "asd@asd.com", phone: null }, firmado)).toBe("asd@asd.com");
    expect(replacedEmail({ display_name: null, email: "VERONSEBASTIAN042@gmail.com", phone: null }, firmado)).toBeNull();
    expect(replacedEmail({ display_name: null, email: null, phone: null }, firmado)).toBeNull();
    expect(replacedEmail({ display_name: null, email: "asd@asd.com", phone: null }, firmado, { isMember: true })).toBeNull();
  });
  test("un nombre totalmente distinto se reemplaza por el firmado (lo declarado bajo juramento manda)", () => {
    expect(contactCompletion({ display_name: "María Gómez", email: firmado.email, phone: firmado.phone }, firmado)).toEqual({ display_name: "Oscar Sebastian Veron" });
  });
  test("replacedName: avisa solo cuando reemplaza a otra persona, no a una versión parcial", () => {
    expect(replacedName({ display_name: "María Gómez", email: null, phone: null }, firmado)).toBe("María Gómez");
    expect(replacedName({ display_name: "Sebastian Veron", email: null, phone: null }, firmado)).toBeNull();
    expect(replacedName({ display_name: "Contacto", email: null, phone: null }, firmado)).toBeNull();
    expect(replacedName({ display_name: "Oscar Sebastian Veron", email: null, phone: null }, firmado)).toBeNull();
  });
  test("ignora tildes y mayúsculas al comparar nombres", () => {
    expect(contactCompletion({ display_name: "SEBASTIÁN veron", email: firmado.email, phone: firmado.phone }, { ...firmado, display: "Oscar Sebastián Veron" })).toEqual({ display_name: "Oscar Sebastián Veron" });
  });
  test("completa el teléfono si el contacto no lo tenía", () => {
    expect(contactCompletion({ display_name: "Oscar Sebastian Veron", email: firmado.email, phone: null }, firmado)).toEqual({ phone: "5491126739723" });
  });
});
