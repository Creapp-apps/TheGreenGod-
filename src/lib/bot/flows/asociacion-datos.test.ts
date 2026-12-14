import { describe, expect, it } from "vitest";
import { advance, ASOC_MAX_INVALID, type BotContext, type BotSession } from "../state-machine";

const ctx: BotContext = { channel: "whatsapp" };
const sess = (over: Partial<BotSession> = {}): BotSession => ({ state: "a_datos", retries: 0, consent: true, answers: { flujo: "asociacion" }, ...over });
const text = (t: string) => ({ kind: "text" as const, text: t });

const TODO = `Nombre: Ana Pérez
Fecha de nacimiento: 15/03/1990
DNI: 30123456
Email: ana@mail.com
Código: ABC123DEF4567
Domicilio: Av. Siempre Viva 742
Localidad: Rosario
Provincia: Santa Fe
Profesional tratante: Dra. Gómez
Matrícula: MN 1234
Diagnóstico: insomnio`;

describe("a_datos: todos los datos en un solo mensaje", () => {
  it("con todo válido guarda todo y pasa al resumen (sin mensajes: lo arma el runner)", () => {
    const o = advance(sess(), text(TODO), ctx);
    expect(o.session.state).toBe("a_resumen");
    expect(o.out).toEqual([]);
    expect(o.effects.filter((e) => e.type === "draft")).toHaveLength(13);
    expect(o.effects.at(-1)).toEqual({ type: "draft_summary" });
    expect(o.session.answers.faltan).toBeUndefined();
  });

  it("con datos faltantes e inválidos: guarda lo bueno, marca lo dudoso y pide SOLO lo que falta", () => {
    const o = advance(sess(), text("Nombre: Ana Pérez\nDNI: 123\nEmail: ana@mail.com"), ctx);
    expect(o.session.state).toBe("a_datos");
    expect(o.effects).toContainEqual({ type: "draft", field: "email", value: "ana@mail.com" });
    expect(o.effects.some((e) => e.type === "draft" && e.field === "dni")).toBe(false);
    const body = o.out[0].body;
    expect(body).toContain("Anoté: Nombre y apellido, Email");
    expect(body).toContain("Revisá estos datos");
    expect(body).toContain("*DNI*");
    expect(body).toContain("DNI (solo números): ");
    expect(body).not.toContain("Email: \n"); // lo ya cargado no se vuelve a pedir
    expect(o.session.answers.faltan?.split(",")).toContain("a_dni");
    expect(o.session.answers.faltan?.split(",")).not.toContain("a_email");
    expect(o.session.retries).toBe(0);
  });

  it("el segundo mensaje completa lo que faltaba (aun sin rótulos si queda un solo dato)", () => {
    const sin = TODO.split("\n").filter((l) => !l.startsWith("Provincia")).join("\n");
    let o = advance(sess(), text(sin), ctx);
    expect(o.session.answers.faltan).toBe("a_provincia");
    o = advance(o.session, text("Santa Fe"), ctx);
    expect(o.session.state).toBe("a_resumen");
    expect(o.effects).toContainEqual({ type: "draft", field: "provincia", value: "Santa Fe" });
  });

  it("no entiende nada: reintenta con la lista y a la tercera deriva a una persona", () => {
    let s = sess();
    let o = advance(s, text("hola buenas"), ctx);
    expect(o.session).toMatchObject({ state: "a_datos", retries: 1 });
    expect(o.out[0].body).toContain("Nombre y apellido: ");
    s = o.session;
    o = advance(s, text("no sé"), ctx);
    expect(o.session.retries).toBe(2);
    o = advance(o.session, text("???"), ctx);
    expect(o.handoff).toBe(true);
    expect(ASOC_MAX_INVALID).toBe(3);
  });

  it("todo inválido de forma repetida también deriva; con avance se reinicia el contador", () => {
    const o = advance(sess({ retries: 2 }), text("DNI: abc"), ctx);
    expect(o.handoff).toBe(true);
    const ok = advance(sess({ retries: 2 }), text("DNI: abc\nEmail: ana@mail.com"), ctx);
    expect(ok.session.retries).toBe(0);
  });

  it("un botón viejo reenvía la lista sin sumar reintento", () => {
    const o = advance(sess(), { kind: "option", optionId: "acepto" }, ctx);
    expect(o.session.retries).toBe(0);
    expect(o.out[0].body).toContain("Nombre y apellido: ");
  });

  it("un dato reescrito que ya estaba cargado se acepta igual (corrección espontánea)", () => {
    const o = advance(sess({ answers: { flujo: "asociacion", faltan: "a_codigo" } }), text("Código: ABC123DEF4567\nDNI: 30123456"), ctx);
    expect(o.effects).toContainEqual({ type: "draft", field: "dni", value: "30123456" });
    expect(o.session.state).toBe("a_resumen");
  });
});

describe("profesional tratante y matrícula se piden a la persona", () => {
  it("paso a paso: el profesional lleva a la matrícula y la matrícula al diagnóstico", () => {
    const o = advance(sess({ state: "a_medico" }), text("Dra. Gómez"), ctx);
    expect(o.session.state).toBe("a_matricula");
    expect(o.effects).toContainEqual({ type: "draft", field: "medico_tratante", value: "Dra. Gómez" });
    const o2 = advance(sess({ state: "a_matricula" }), text("MN 1234"), ctx);
    expect(o2.session.state).toBe("a_diagnostico");
  });
});
