import { describe, expect, it } from "vitest";
import { asocStepsFor } from "./flow";
import { aTextoConRotulos, parseLista, plantilla, tieneRotulos } from "./datos-lista";

const steps = asocStepsFor("whatsapp");
const ig = asocStepsFor("instagram");
const read = (t: string, pend = steps) => parseLista(t, steps, pend);

const COMPLETO = `Nombre y apellido: Gabriela Alejandra Galarza Puig
Fecha de nacimiento (DD/MM/AAAA): 30/04/1974
DNI (solo números): 23.902.712
Email: gabitagaluig@gmail.com
Código de vinculación REPROCANN (13 caracteres): 2kWKqXo618302
Domicilio: Av. Siempre Viva 742
Localidad: Rosario
Provincia: Santa Fe`;

describe("plantilla", () => {
  it("una línea «Rótulo: » por dato del canal (en WhatsApp sin teléfono)", () => {
    expect(plantilla(steps).split("\n")).toHaveLength(8);
    expect(plantilla(steps)).not.toContain("Teléfono");
    expect(plantilla(ig)).toContain("Teléfono (con código de área, solo números): ");
  });
});

describe("parseLista", () => {
  it("lee la lista completa copiada y completada: todo válido", () => {
    const r = read(COMPLETO);
    expect(r.reconocidos).toBe(8);
    expect(r.errores).toEqual({});
    expect(r.ok.a_dni).toEqual({ dni: "23902712" });
    expect(r.ok.a_nombre).toEqual({ nombre: expect.any(String), apellido: expect.any(String) });
    expect(r.ok.a_nacimiento?.fecha_nacimiento).toBe("1974-04-30");
  });
  it("separa lo válido de lo inválido con el mensaje del validador", () => {
    const r = read("DNI: 123\nEmail: ana@mail.com\nCódigo: corto");
    expect(r.ok.a_email).toEqual({ email: "ana@mail.com" });
    expect(Object.keys(r.errores).sort()).toEqual(["a_codigo", "a_dni"]);
    expect(r.errores.a_dni!.length).toBeGreaterThan(5);
  });
  it("tolera viñetas, numeración, negritas, sinónimos, mayúsculas y «=»", () => {
    const r = read("1) *DNI*: 23902712\n- mail = ana@mail.com\n• Dirección: Calle 1 123\nCIUDAD: Rosario");
    expect(Object.keys(r.ok).sort()).toEqual(["a_dni", "a_domicilio", "a_email", "a_localidad"]);
  });
  it("una línea en blanco («DNI:») no cuenta: la plantilla sin tocar no se lee como datos", () => {
    expect(read(plantilla(steps)).reconocidos).toBe(0);
  });
  it("no toma pasos que no son del canal (teléfono en WhatsApp)", () => {
    expect(read("Teléfono: 1167497341").reconocidos).toBe(0);
    expect(parseLista("Teléfono: 1167497341", ig, ig).ok.a_telefono).toEqual({ telefono: "1167497341" });
  });
  it("sin rótulos: con un solo pendiente el texto es ese dato", () => {
    const codigo = steps.filter((s) => s.state === "a_codigo");
    expect(read("2kWKqXo618302", codigo).ok.a_codigo).toEqual({ codigo_vinculacion: "2kWKqXo618302" });
  });
  it("sin rótulos: tantas líneas como pasos se leen en orden", () => {
    const nueve = ["Nicolás Albarracín", "16/03/1997", "40241910", "nico@mail.com", "ABC123DEF4567", "Felipe Lavallol 105", "Isidro Casanova", "Buenos Aires"];
    const r = read(nueve.join("\n"));
    expect(r.ok.a_dni).toEqual({ dni: "40241910" });
    expect(r.ok.a_domicilio).toEqual({ domicilio: "Felipe Lavallol 105" });
    expect(r.ok.a_provincia).toEqual({ provincia: "Buenos Aires" });
  });

  it("con menos líneas que eso no se adivina por orden: DNI y email por su forma; un nombre de 2+ palabras en varias líneas también (el resumen lo confirma)", () => {
    const r = read(["Ana Pérez", "30123456", "ana@mail.com"].join("\n"));
    expect(r.reconocidos).toBe(3);
    expect(r.ok.a_nombre).toEqual({ nombre: "Ana", apellido: "Pérez" });
  });
  it("una sola línea con letras no se toma por nombre (puede ser una pregunta o una frase)", () => {
    expect(read("Ana Pérez").reconocidos).toBe(0);
  });

  it("sin rótulos: tantas líneas como pendientes se leen en orden", () => {
    const dos = steps.filter((s) => ["a_dni", "a_email"].includes(s.state));
    expect(read("23902712\nana@mail.com", dos).ok).toEqual({ a_dni: { dni: "23902712" }, a_email: { email: "ana@mail.com" } });
  });
  it("sin rótulos y sin coincidencia de cantidad: no entiende nada", () => {
    expect(read("hola, ¿cuánto sale?").reconocidos).toBe(0);
  });
});

describe("tieneRotulos / aTextoConRotulos", () => {
  it("detecta rótulos y arma texto que vuelve a leerse igual", () => {
    expect(tieneRotulos("Me llamo Ana y mi DNI es 23902712", steps)).toBe(false);
    expect(tieneRotulos("DNI: 23902712", steps)).toBe(true);
    const t = aTextoConRotulos({ a_dni: "23.902.712", a_email: "ana@mail.com", a_provincia: "  " });
    expect(read(t).ok).toEqual({ a_dni: { dni: "23902712" }, a_email: { email: "ana@mail.com" } });
  });
});

describe("parseLista: caso real (IG) con rótulos sin «:» y dato dentro del paréntesis", () => {
  const NICO = `Nombre y apellido: Nicolas Ismael Lopez
Fecha de nacimiento (03/07/2007):
DNI 47797611
Email: 47797611nico.lopez@gmail.com
Teléfono 2302576416
Código de vinculación REPROCANN (13 caracteres):
Domicilio: Barrio san Carlos pasaje Mercedes de san martin
Localidad: Realico
Provincia:La pampa`;
  it("lee nacimiento (en el paréntesis), DNI y teléfono sin «:»; el código vacío queda pendiente", () => {
    const r = parseLista(NICO, ig, ig);
    expect(r.ok.a_nacimiento?.fecha_nacimiento).toBe("2007-07-03");
    expect(r.ok.a_dni).toEqual({ dni: "47797611" });
    expect(r.ok.a_telefono).toBeDefined();
    expect(r.ok.a_provincia).toBeDefined();
    expect(r.ok.a_codigo).toBeUndefined();
    expect(r.errores.a_codigo).toBeUndefined();
  });
  it("«Teléfono 2302 576416» con espacio también se lee", () => {
    expect(parseLista("Teléfono 2302 576416", ig, ig).ok.a_telefono).toBeDefined();
  });
  it("la instrucción de la plantilla entre paréntesis no se toma como dato", () => {
    const r = parseLista("Fecha de nacimiento (DD/MM/AAAA):\nCódigo de vinculación REPROCANN (13 caracteres):", ig, ig);
    expect(r.reconocidos).toBe(0);
  });
  it("datos sueltos sin rótulo y fuera de orden se leen por su forma", () => {
    const r = parseLista("47797611\n2302576416\n03/07/2007", ig, ig);
    expect(r.ok.a_dni).toEqual({ dni: "47797611" });
    expect(r.ok.a_nacimiento?.fecha_nacimiento).toBe("2007-07-03");
    expect(r.ok.a_telefono).toBeDefined();
  });
  it("con rótulos y un DNI suelto en otra línea, el suelto se lee si falta", () => {
    const r = parseLista("Nombre: Ana Pérez\n47797611", ig, ig);
    expect(r.ok.a_dni).toEqual({ dni: "47797611" });
  });
  it("«nombre completo» no se confunde con «nombre»: gana el rótulo más largo", () => {
    expect(parseLista("Nombre y apellido Ana Pérez", ig, ig).ok.a_nombre).toBeDefined();
  });
});

describe("parseLista: datos en varios mensajes sueltos (ráfaga unida)", () => {
  const ig2 = (t: string) => parseLista(t, ig, ig);
  it("nombre, fecha en palabras, DNI, teléfono, domicilio, localidad y provincia sin rótulos", () => {
    const r = ig2("Leonardo Ceccarelli\n25 de junio de 1985\n31611816\n2914371092\nBrickman 41\nBahia Blanca\nBuenos Aires");
    expect(r.errores).toEqual({});
    expect(Object.keys(r.ok).sort()).toEqual(["a_dni", "a_domicilio", "a_localidad", "a_nacimiento", "a_nombre", "a_provincia", "a_telefono"].sort());
  });
  it("un teléfono de 9 dígitos se reconoce como teléfono (y su validador decide)", () => {
    const r = ig2("291437092\nLeonardo Ceccarelli");
    expect(r.reconocidos).toBe(2);
  });
  it("un solo mensaje con una pregunta no se lee como nombre", () => {
    const r = ig2("¿Cómo subo el consentimiento informado?");
    expect(r.reconocidos).toBe(0);
  });
});
