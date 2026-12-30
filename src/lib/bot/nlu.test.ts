import { afterEach, beforeEach, describe, expect, it, test, vi } from "vitest";

const bumpUsage = vi.hoisted(() => vi.fn());
const peekUsage = vi.hoisted(() => vi.fn());
const generateText = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/usage/usage", () => ({ bumpUsage, peekUsage }));
vi.mock("ai", async (orig) => ({ ...(await orig<object>()), generateText }));

import { classifyDeterministic, classifyReply, detectGlobalIntent, isPing, mapLlmResult, matchAyudaDato, declaraReprocannActivo, quiereAsociarse, matchQuestionTopic, matchTopic, matchTopics, splitQuestion, esDificultad, dificultadCultivo } from "./nlu";
import type { BotOption } from "./flow.types";

const OPTIONS: BotOption[] = [
  { id: "tramitar", label: "Tramitar REPROCANN por primera vez" },
  { id: "renovar", label: "Renovar REPROCANN" },
  { id: "asociarme", label: "Ya tengo REPROCANN: quiero asociarme a la ONG" },
  { id: "otra_consulta", label: "Otra consulta" },
];

const TID = "11111111-1111-4111-8111-111111111111";
const cr = (i: { text: string; options?: BotOption[] }) => classifyReply({ ...i, tenantId: TID, ongName: "ONG Uno" });

beforeEach(() => {
  bumpUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 0, limit: null });
  peekUsage.mockReset().mockResolvedValue({ level: "ok", monthTotal: 0, limit: null });
  generateText.mockReset().mockResolvedValue({ output: { optionId: "renovar" } });
});
afterEach(() => vi.unstubAllEnvs());

describe("classifyReply (determinista)", () => {
  test("match numérico directo", async () => {
    expect(await cr({ text: "2", options: OPTIONS })).toEqual({
      kind: "option",
      optionId: "renovar",
    });
  });

  test("número fuera de rango no matchea", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(await cr({ text: "9", options: OPTIONS })).toEqual({
      kind: "intent",
      intent: "no_entendido",
    });
  });

  test("match exacto de label (sin tildes/mayúsculas)", async () => {
    expect(await cr({ text: "renovar reprocann", options: OPTIONS })).toEqual({
      kind: "option",
      optionId: "renovar",
    });
  });

  test("pedido de humano determinista", async () => {
    expect(await cr({ text: "quiero hablar con una persona", options: OPTIONS })).toEqual({
      kind: "intent",
      intent: "humano",
    });
    expect(await cr({ text: "Me atiende alguien?" })).toEqual({
      kind: "intent",
      intent: "humano",
    });
  });

  test("la palabra sola «persona»/«humano» deriva (classifyReply y detectGlobalIntent)", async () => {
    for (const text of ["persona", "Persona.", "humano", "una persona", "HUMANO!", "asesora", "operador", "agente"]) {
      expect(await cr({ text, options: OPTIONS })).toEqual({ kind: "intent", intent: "humano" });
      expect(detectGlobalIntent(text)).toEqual({ kind: "intent", intent: "humano" });
    }
  });
  test("«persona» dentro de una frase más larga no deriva (detectGlobalIntent)", () => {
    for (const text of ["Calle La Persona 123", "dolor que afecta a la persona", "persona jurídica", "humano 12"]) {
      expect(detectGlobalIntent(text)).toBeNull();
    }
  });

  test("consultas de dispensa se derivan a una persona", async () => {
    expect(await cr({ text: "hacen dispensa?" })).toEqual({ kind: "intent", intent: "humano" });
  });
  test("pedir el catálogo no deriva: es el tema «catalogo» (link a la web)", async () => {
    for (const text of ["Me pasas catálogo", "¿tienen catálogo de genéticas?", "que cepas tienen"]) {
      expect(await classifyReply({ text, tenantId: "t", ongName: "ONG", topics: true })).toEqual({ kind: "topic", topic: "catalogo" });
    }
  });
  test("consultas de venta (flores, gramos) no derivan: se aclara que no hay nada a la venta (tema no_venta)", async () => {
    for (const text of ["quiero comprar flores", "cuánto sale el gramo de aceite", "ahi cannabis ala venta con reprocann"]) {
      expect(await classifyReply({ text, tenantId: "t", ongName: "ONG", topics: true })).toEqual({ kind: "topic", topic: "no_venta" });
    }
  });
  test("preguntas del trámite no se derivan", async () => {
    for (const text of ["cuánto cuesta el trámite", "cuánto tarda el reprocann", "quiero asociarme"]) {
      expect(await cr({ text })).not.toEqual({ kind: "intent", intent: "humano" });
    }
  });
  test("intent menu por palabras clave", async () => {
    for (const text of ["menu", "Menú", "inicio", "Volver", "volver al menú", "empezar de nuevo", "Empezar de nuevo!"]) {
      expect(await cr({ text, options: OPTIONS })).toEqual({ kind: "intent", intent: "menu" });
    }
  });
  test("menu no se dispara dentro de texto largo", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    for (const text of ["vivo en inicio de calle 5", "quiero volver a tramitar el reprocann"]) {
      expect(await cr({ text })).not.toEqual({ kind: "intent", intent: "menu" });
    }
  });
  test("sin match en modo simulado → no_entendido", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(await cr({ text: "qué onda con el clima", options: OPTIONS })).toEqual({
      kind: "intent",
      intent: "no_entendido",
    });
    expect(await cr({ text: "asdf" })).toEqual({
      kind: "intent",
      intent: "no_entendido",
    });
  });
});

describe("mapLlmResult", () => {
  test("optionId válido → option", () => {
    expect(mapLlmResult({ optionId: "renovar" }, OPTIONS)).toEqual({ kind: "option", optionId: "renovar" });
  });
  test("optionId inventado → no_entendido", () => {
    expect(mapLlmResult({ optionId: "xxx" }, OPTIONS)).toEqual({ kind: "intent", intent: "no_entendido" });
  });
  test("intent humano → humano", () => {
    expect(mapLlmResult({ intent: "humano" }, OPTIONS)).toEqual({ kind: "intent", intent: "humano" });
  });
  test("vacío → no_entendido", () => {
    expect(mapLlmResult({}, undefined)).toEqual({ kind: "intent", intent: "no_entendido" });
  });
});

describe("classifyReply (medición por ONG)", () => {
  test("capa determinista no llama a bumpUsage", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "key");
    await cr({ text: "2", options: OPTIONS });
    await cr({ text: "quiero hablar con una persona", options: OPTIONS });
    expect(bumpUsage).not.toHaveBeenCalled();
    expect(generateText).not.toHaveBeenCalled();
  });

  test("llamada al modelo suma 1 nlu_calls para el tenantId recibido", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "key");
    expect(await cr({ text: "quiero renovar la mía", options: OPTIONS })).toEqual({ kind: "option", optionId: "renovar" });
    expect(bumpUsage).toHaveBeenCalledTimes(1);
    expect(bumpUsage).toHaveBeenCalledWith(TID, "nlu_calls");
  });

  test("nivel hard → NO_ENTENDIDO sin llamar a generateText", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "key");
    peekUsage.mockResolvedValue({ level: "hard", monthTotal: 10, limit: 10 });
    expect(await cr({ text: "quiero renovar la mía", options: OPTIONS })).toEqual({ kind: "intent", intent: "no_entendido" });
    expect(generateText).not.toHaveBeenCalled();
    expect(bumpUsage).not.toHaveBeenCalled();
  });

  test("si generateText falla no se suma nlu_calls", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "key");
    generateText.mockRejectedValue(new Error("gateway"));
    expect(await cr({ text: "quiero renovar la mía", options: OPTIONS })).toEqual({ kind: "intent", intent: "no_entendido" });
    expect(peekUsage).toHaveBeenCalledWith(TID, "nlu_calls");
    expect(bumpUsage).not.toHaveBeenCalled();
  });

  test("el system prompt contiene el nombre de la ONG y ningún texto de otra", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "key");
    await cr({ text: "quiero renovar la mía", options: OPTIONS });
    const system = generateText.mock.calls[0][0].system as string;
    expect(system).toContain("ONG Uno");
    expect(system).not.toMatch(/ONG Dos|The Green God/);
  });
});

// Frases reales de Instagram/WhatsApp (conversaciones del 2026-12) que el bot no entendía.
describe("matchTopic / matchQuestionTopic / isPing", () => {
  test.each([
    ["Quiero saber precios", "costo"],
    ["Hola cuánto cuesta asociarse cuento con mi repro", "costo"],
    ["Cuanto cuesta?", "costo"],
    ["Hacen reprocann", "asociarme"],
    ["Quiero hacer reprocann", "asociarme"],
    ["vi que tiene cupos para la ONG", "asociarme"],
    ["¿Cuánto demora?", "tiempo"],
    ["quiero un turno", "turno"],
    ["como funciona la cuota mensual", "cuota"],
    ["quiero saber si puedo comprar sin asociarme pagando todos los meses", "comprar"],
    ["¿Hay manera de que lo envíen hasta acá?", "envio"],
    ["¿Hacen envíos?", "envio"],
    ["tengo miedo de que sea una estafa", "confianza"],
    ["Entro a la web para asociarme?", "web"],
    ["De donde son uds?", "ubicacion"],
    ["Si voy a poder obtener beneficios lo tramito", "beneficios"],
    ["¿Qué ventajas tiene asociarme?", "beneficios"],
    ["¿Dónde están ubicados?", "ubicacion"],
    ["yo cultivo y quiero fumar de ahí también", "cultivo"],
    ["Hola quería información sobre cómo asociarme y cuánto costaba. A penas tenga el dinero iniciaré el trámite", "costo"],
    ["cuánto costaba asociarme", "costo"],
  ] as const)("%s -> %s", (text, topic) => expect(matchTopic(text)).toBe(topic));

  test("lo que no es del FAQ no matchea", () => {
    for (const t of ["Federico Pedreira", "37760422", "Av. Cabildo 1234", "ok", ""]) expect(matchTopic(t)).toBeNull();
  });

  test("en un paso de datos solo cuenta si tiene forma de pregunta y no es asociarme", () => {
    expect(matchQuestionTopic("Quiero saber precios")).toBe("costo");
    expect(matchQuestionTopic("cuanto sale?")).toBe("costo");
    expect(matchQuestionTopic("Juan Carlos Valor")).toBeNull(); // nombre con «valor»
    expect(matchQuestionTopic("Calle Socios Fundadores 12")).toBeNull();
    expect(matchQuestionTopic("quiero asociarme")).toBeNull();
  });

  test("saludos y tanteos", () => {
    for (const t of ["Hola", "Ahora si?", "buenas tardes", "Hola!!", "holaaa"]) expect(isPing(t)).toBe(true);
    for (const t of ["Hola cuánto cuesta", "2", "quiero hacer reprocann"]) expect(isPing(t)).toBe(false);
  });

  test("classifyReply con topics:true devuelve el tema; sin la marca, no", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(await classifyReply({ text: "Hacen reprocann", options: OPTIONS, tenantId: TID, ongName: "X", topics: true })).toEqual({ kind: "topic", topic: "asociarme" });
    expect(await classifyReply({ text: "Hacen reprocann", options: OPTIONS, tenantId: TID, ongName: "X" })).toEqual({ kind: "intent", intent: "no_entendido" });
  });
});

describe("matchTopic: vocabulario ampliado (rioplatense, tipeos, frases largas)", () => {
  const CASES: [string, string][] = [
    // costo
    ["cuánto sale", "costo"], ["cuanto me sale el tramite", "costo"], ["Cuánto cobran?", "costo"], ["que precio tiene", "costo"],
    ["presios", "costo"], ["cuanto cuestaaaa", "costo"], ["es gratis?", "costo"], ["tiene algun costo", "costo"], ["valor de la consulta", "costo"],
    ["aceptan mercado pago", "costo"], ["hay descuento", "costo"], ["cuanto hay que pagar", "costo"], ["pasame los valores", "costo"],
    ["cuanto es la cuota", "costo"], ["me pasas los precios porfa", "costo"], ["cuanto cuesta el autocultivo", "costo"],
    // tiempo
    ["cuanto tarda", "tiempo"], ["cuantos dias demora", "tiempo"], ["cuando me aprueban", "tiempo"], ["es urgente", "tiempo"], ["cuantas semanas", "tiempo"], ["cuanto falta para que salga", "tiempo"],
    // turno
    ["quiero sacar turno", "turno"], ["necesito una cita", "turno"], ["quiero agendar", "turno"], ["hay videollamada", "turno"], ["atienden sabado", "turno"], ["quiero cancelar mi turno", "turno"], ["tienen disponibilidad", "turno"],
    // cuota y dispensa
    ["que es la dispensa", "cuota"], ["como funciona la cuota mensual y la dispensa", "cuota"], ["cual es la metodologia", "cuota"], ["que incluye la cuota", "cuota"],
    // datos
    ["que hacen con mis datos", "datos"], ["es seguro dar mi dni", "datos"], ["politica de privacidad", "datos"], ["proteccion de datos", "datos"],
    // asociarme
    ["quiero ser socio", "asociarme"], ["Hola quiero información", "asociarme"], ["me pasas info", "asociarme"], ["como me anoto", "asociarme"], ["quiero hacerme socia", "asociarme"], ["que requisitos hay", "asociarme"], ["que papeles tengo que llevar", "asociarme"], ["hay cupos?", "asociarme"], ["como empiezo", "asociarme"], ["quiero renovar mi repro", "asociarme"], ["necesito el reprocan", "asociarme"], ["tengo el reprocann vencido", "asociarme"], ["hacen repro", "asociarme"], ["sacan el reprocann para autocultivo", "asociarme"], ["quiero tramitar", "asociarme"], ["quiero entrar al club", "asociarme"], ["como es el proceso", "asociarme"],
    // reprocann
    ["que es el reprocann", "reprocann"], ["para que sirve el reprocann", "reprocann"], ["cuantas plantas puedo tener", "reprocann"], ["que dice la ley 27350", "reprocann"], ["cuanto dura la vigencia", "reprocann"], ["es legal el cultivo", "reprocann"], ["se puede hacer aceite", "reprocann"],
  ];
  test.each(CASES)("%s -> %s", (text, topic) => expect(matchTopic(text)).toBe(topic));

  test("datos y mensajes comunes NO matchean ningún tema", () => {
    const NEG = [
      "Federico Pedreira", "María José Gómez", "Juan Carlos Pérez", "37760422", "13/04/1993", "nombre@ejemplo.com", "11 3623 7417",
      "Av. Cabildo 1234 piso 3", "Calle 25 de Mayo 450", "Rosario", "Santa Fe", "Buenos Aires", "ok", "gracias", "si", "no", "dale", "perfecto",
      "MN 123456", "AB-1234-CD", "dolor crónico de espalda", "ansiedad y insomnio",
    ];
    for (const t of NEG) expect(matchTopic(t), t).toBeNull();
  });

  test("en pasos de datos: preguntas se desvían; los datos no", () => {
    expect(matchQuestionTopic("quiero saber cuanto cuesta", "a_nombre")).toBe("costo");
    expect(matchQuestionTopic("¿cómo funciona la cuota mensual y la dispensa?", "a_dni")).toBe("cuota");
    expect(matchQuestionTopic("tengo una duda con los precios", "a_email")).toBe("costo");
    for (const t of ["Dra. Ana Pérez", "Av. Libertador 123", "Juan Valor", "María Cuota", "Socios Unidos 55"]) expect(matchQuestionTopic(t, "a_nombre"), t).toBeNull();
  });
});

describe("splitQuestion (datos + pregunta en un mismo mensaje)", () => {
  const datos = ["Nicolás Albarracín", "16/03/1997", "40241910", "nico@mail.com", "Felipe Lavallol 105"];

  test("separa la pregunta de costo del final y deja los datos", () => {
    const r = splitQuestion([...datos, "Me gustaría saber el costo mensual y que incluye"].join("\n"));
    expect(r?.topic).toBe("costo");
    expect(r?.datos).toBe(datos.join("\n"));
  });

  test("también con la pregunta al principio o con rótulos", () => {
    expect(splitQuestion(["¿Cuánto cuesta la cuota mensual?", ...datos].join("\n"))?.datos).toBe(datos.join("\n"));
    const lab = ["Nombre: Ana Pérez", "DNI: 30123456", "Quiero saber cuanto cuesta todo"];
    expect(splitQuestion(lab.join("\n"))).toEqual({ datos: "Nombre: Ana Pérez\nDNI: 30123456", topic: "costo" });
  });

  test("sin pregunta, de una sola línea o con direcciones que nombran un tema: null", () => {
    expect(splitQuestion(datos.join("\n"))).toBeNull();
    expect(splitQuestion("Me gustaría saber el costo mensual y que incluye")).toBeNull();
    expect(splitQuestion(["Ana Pérez", "30123456", "Av. del Valor 123", "Rosario"].join("\n"))).toBeNull();
  });
});

describe("isPing: saludos con signos", () => {
  test.each(["Buenas", "Buenas!", "buenas!!", "¡Buenas!", "Hola!", "Buenas tardes!", "Buen día", "Como estan?"])("%s", (t) => {
    expect(isPing(t)).toBe(true);
  });
});

describe("matchTopics (preguntas dobles)", () => {
  it("separa asociarme y costo en el orden preguntado", () => {
    expect(matchTopics("Hola quería información sobre cómo asociarme y cuánto costaba. A penas tenga el dinero iniciaré el trámite")).toEqual(["asociarme", "costo"]);
  });
  it("una sola consulta devuelve un solo tema", () => {
    expect(matchTopics("cuánto cuesta la cuota de socio")).toHaveLength(1);
    expect(matchTopics("gracias")).toEqual([]);
  });
});

describe("matchAyudaDato (para qué se piden los datos)", () => {
  it.each([
    ["los datos para que serian?"],
    ["para qué son los datos que piden"],
    ["¿Para qué me solicitan mis datos?"],
    ["por que me piden el dni?"],
    ["¿qué hacen con mi información?"],
    ["para que necesitan tantos datos"],
    ["con qué fin piden mis datos personales"],
    ["cual es el motivo de pedir los datos"],
    ["y esos datos para que son"],
  ])("«%s» pregunta el motivo", (t) => {
    expect(matchAyudaDato(t, "a_datos")).toBe("a_porque");
    expect(matchAyudaDato(t, "a_nombre")).toBe("a_porque");
  });
  it("no confunde datos reales ni otras dudas", () => {
    expect(matchAyudaDato("Nombre y apellido: Ana", "a_datos")).toBeNull();
    expect(matchAyudaDato("donde encuentro el codigo de vinculacion?", "a_datos")).toBe("a_codigo");
  });
});

describe("matchAyudaDato (duda sobre el código de vinculación)", () => {
  it.each([
    ["Cual seria los 13 caracteres"],
    ["Codigo de vinculacion que seria?"],
    ["¿dónde encuentro el código de vinculación?"],
    ["no encuentro el código"],
    ["no tengo el codigo de vinculacion"],
  ])("«%s» es una duda", (t) => {
    expect(matchAyudaDato(t, "a_datos")).toBe("a_codigo");
  });
  it("en la lista de datos alcanza con tocar el tema; en un paso suelto exige forma de pregunta", () => {
    expect(matchAyudaDato("codigo de vinculacion que seria", "a_datos")).toBe("a_codigo");
    expect(matchAyudaDato("calle 5 codigo postal 1234 donde vivo", "a_domicilio")).toBeNull();
  });
  it("un dato no es una duda", () => {
    expect(matchAyudaDato("2kWKqXo618302", "a_datos")).toBeNull();
    expect(matchAyudaDato("Nombre y apellido: Ana", "a_datos")).toBeNull();
  });
});

describe("no_venta", () => {
  it.each([
    ["Hola como va , ahi cannabis ala venta con reprocann"],
    ["venden flores?"],
    ["Aca venden Flores junto al reproccan"],
    ["hay marihuana a la venta"],
    ["cuanto sale el gramo de cannabis"],
    ["tienen flores disponibles?"],
  ])("«%s» -> no_venta", (t) => {
    expect(matchTopic(t)).toBe("no_venta");
  });
  it.each([
    ["hay que renovar el reprocann para cultivar plantas"],
    ["quiero comprar sin asociarme pagando todos los meses"],
    ["que es el cannabis medicinal"],
    ["cuanto cuesta la consulta"],
  ])("«%s» NO es no_venta", (t) => {
    expect(matchTopic(t)).not.toBe("no_venta");
  });
});

describe("declaraReprocannActivo / quiereAsociarse", () => {
  it.each([
    ["Quiero asociarme, tengo repro vigente"],
    ["tengo el reprocann activo"],
    ["mi reprocann está vigente"],
  ])("«%s» declara REPROCANN activo", (t) => expect(declaraReprocannActivo(t)).toBe(true));
  it.each([
    ["no tengo reprocann"],
    ["hola cuento con reprocann"], // a secas puede estar vencido: se pregunta
    ["ya tengo el reprocann"],
    ["tengo el reprocann vencido"],
    ["tengo repro pendiente"],
    ["tengo reprocann en trámite"],
    ["si tengo reprocann, ¿cuánto sale?"],
    ["quiero hacer el reprocann"],
    ["todavía no tengo el repro"],
  ])("«%s» NO lo declara", (t) => expect(declaraReprocannActivo(t)).toBe(false));
  it("«dispensan? tengo reprocann vigente» no se deriva a una persona", () => {
    expect(classifyDeterministic("Hola buenas tardes una consulta, ustedes dispensan? Yo tengo el reprocann vigente")).toBeNull();
    expect(classifyDeterministic("hacen dispensa?")).toEqual({ kind: "intent", intent: "humano" });
  });
  it("quiereAsociarse: pedido de alta", () => {
    expect(quiereAsociarse("Hola Fede quiero asociarme")).toBe(true);
    expect(quiereAsociarse("cuánto cuesta asociarme")).toBe(false);
  });
});

describe("blindaje: pedido de contacto, dificultad y ubicación", () => {
  it.each([
    "Algun teléfono para comunicarme??",
    "no tenes algun telefono para comunicarme mañana",
    "me pueden llamar?",
    "que me llamen por favor",
    "hay alguien por ahí?",
  ])("«%s» es un pedido de persona", (t) => {
    expect(detectGlobalIntent(t)).toEqual({ kind: "intent", intent: "humano" });
  });

  it("«no me deja cambiar el lugar de cultivo» es una dificultad y deriva; «no puedo cultivar» no", () => {
    expect(esDificultad("Buenas no me deja cambia el lugar de cultivo")).toBe(true);
    expect(dificultadCultivo("no me deja cambiar la dirección de cultivo desde el celular")).toBe(true);
    expect(esDificultad("no puedo subir el consentimiento")).toBe(true);
    expect(detectGlobalIntent("no puedo cultivar porque vivo en un dpto")).toBeNull();
    expect(detectGlobalIntent("Brickman 41")).toBeNull();
  });

  it("«¿de qué localidad son?» es la pregunta de ubicación", () => {
    expect(matchQuestionTopic("De que localidad son ?", "a_datos")).toBe("ubicacion");
    expect(matchQuestionTopic("de donde son ustedes ?", "a_datos")).toBe("ubicacion");
  });

  it("«¿cómo subo el consentimiento?» es una duda sobre los documentos", () => {
    expect(matchAyudaDato("Como subo concentimiento informado?", "a_datos")).toBe("a_docs");
    expect(matchAyudaDato("dónde mando el dni", "a_datos")).toBe("a_docs");
  });
});
