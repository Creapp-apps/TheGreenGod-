import { describe, expect, it } from "vitest";
import { DEFAULT_PLAN, type IncorporacionPlan } from "@/lib/incorporacion/plan";
import {
  costoAnswer, cuotaAnswer, countMissingBotFaq, BOT_FAQ_EXTRA_LIMITS, DOCTOR_PUBLIC_COLUMNS, EMPTY_BOT_FAQ, parseBotFaq, parseBotFaqExtra, validateBotFaqExtra, type DoctorRow,
} from "./faq-config";

const doc = (o: Partial<DoctorRow> = {}): DoctorRow => ({
  full_name: "Dra. Ana Pérez", matricula: "MN 123", especialidad: "Clínica médica", refeps: "R-77", fee_amount: null, ...o,
});

describe("parseBotFaq plazo", () => {
  it("opcional: se limpia, va en una línea y lo pasado de largo se ignora", () => {
    expect(parseBotFaq({ plazo: " entre 24 y\n48 hs " }).plazo).toBe("entre 24 y 48 hs");
    expect(parseBotFaq({ plazo: "x".repeat(81) }).plazo).toBe("");
    expect(parseBotFaq({}).plazo).toBe("");
  });
});

describe("parseBotFaq", () => {
  it("tolera basura", () => {
    expect(parseBotFaq(null)).toEqual(EMPTY_BOT_FAQ);
    expect(parseBotFaq("x")).toEqual(EMPTY_BOT_FAQ);
    expect(parseBotFaq({ consulta: 5, valores: "a".repeat(601) })).toEqual(EMPTY_BOT_FAQ);
  });
  it("limpia espacios y saltos en los valores cortos", () => {
    expect(parseBotFaq({ consulta: "  $60.000\n(efectivo) " }).consulta).toBe("$60.000 (efectivo)");
  });
});

describe("costoAnswer", () => {
  it("usa lo que cargó la ONG, aunque el médico tenga honorario", () => {
    const a = costoAnswer({ ...EMPTY_BOT_FAQ, consulta: "$60.000", cuota: "$20.000" }, [doc({ fee_amount: 90000 })])!;
    const txt = a.join("\n");
    expect(txt).toContain("Consulta médica: $60.000");
    expect(txt).toContain("Cuota de socio: $20.000");
    expect(txt).not.toContain("90");
  });
  it("sin carga de la ONG usa el honorario del médico", () => {
    expect(costoAnswer(EMPTY_BOT_FAQ, [doc({ fee_amount: "90000" })])!.join("\n")).toContain("Consulta médica: $90.000");
    expect(costoAnswer(EMPTY_BOT_FAQ, [doc({ fee_amount: 90000 }), doc({ fee_amount: 60000 })])!.join("\n")).toContain("desde $60.000");
  });
  it("sin nada devuelve undefined (queda el texto genérico)", () => {
    expect(costoAnswer(EMPTY_BOT_FAQ, [doc({ fee_amount: null }), doc({ fee_amount: 0 })])).toBeUndefined();
  });
  it("solo texto libre también cuenta como cargado", () => {
    const a = costoAnswer({ ...EMPTY_BOT_FAQ, valores: "Autocultivo: $90.000" }, [doc({ fee_amount: 5 })])!;
    expect(a).toEqual(["El trámite ante el Estado es gratuito.", "Autocultivo: $90.000"]);
  });
});

describe("DOCTOR_PUBLIC_COLUMNS", () => {
  it("la lectura de doctors es una lista blanca sin datos personales", () => {
    const cols = DOCTOR_PUBLIC_COLUMNS.split(",");
    for (const bad of ["dni", "cuit", "email", "phone", "birth_date", "address", "documents", "bio", "notes"]) expect(cols).not.toContain(bad);
  });
});

describe("cuotaAnswer (¿Cómo funciona la cuota mensual y la dispensa?)", () => {
  const costo = ["El trámite ante el Estado es gratuito."];
  it("usa el texto de «Cuota y dispensa» y reemplaza {{cuota}} por el valor cargado", () => {
    const cfg = { ...EMPTY_BOT_FAQ, cuota: "$40.000", dispensa: "La cuota es de {{cuota}}.\n\nEsos {{cuota}} cubren 4 gramos." };
    expect(cuotaAnswer(cfg, undefined, costo)).toEqual(["La cuota es de $40.000.", "Esos $40.000 cubren 4 gramos."]);
  });
  it("sin cuota cargada usa la expensa del plan; sin ninguna, «la cuota»", () => {
    const cfg = { ...EMPTY_BOT_FAQ, dispensa: "Son {{cuota}}." };
    expect(cuotaAnswer(cfg, { expensa_monto: 25000 } as never, costo)![0]).toMatch(/25\.000/);
    expect(cuotaAnswer(cfg, undefined, costo)).toEqual(["Son la cuota."]);
  });
  it("sin texto cargado responde como «¿Cuánto cuesta?»", () => {
    expect(cuotaAnswer(EMPTY_BOT_FAQ, undefined, costo)).toBe(costo);
  });
});

describe("costoAnswer con el plan de incorporación", () => {
  const plan = (o: Partial<IncorporacionPlan> = {}): IncorporacionPlan => ({
    ...DEFAULT_PLAN, alta_monto: 40000, expensa_monto: 60000, alta_descontable: true, ...o,
  });

  it("si la ONG no cargó la cuota, la toma del plan (cuota y alta, con el descuento)", () => {
    const txt = costoAnswer({ ...EMPTY_BOT_FAQ, consulta: "$30.000" }, [], plan())!.join("\n");
    expect(txt).toContain("Consulta médica: $30.000");
    expect(txt).toContain("Cuota de socio: $60.000 por mes");
    expect(txt).toContain("Alta de asociación: $40.000");
    expect(txt).toContain("El alta se descuenta de tu primera membresía mensual.");
  });

  it("sin descuento no se promete", () => {
    const txt = costoAnswer(EMPTY_BOT_FAQ, [], plan({ alta_descontable: false }))!.join("\n");
    expect(txt).toContain("Cuota de socio: $60.000 por mes");
    expect(txt).not.toContain("se descuenta");
  });

  it("la cuota cargada a mano en Ajustes gana sobre el plan", () => {
    const txt = costoAnswer({ ...EMPTY_BOT_FAQ, cuota: "$20.000" }, [], plan())!.join("\n");
    expect(txt).toContain("Cuota de socio: $20.000");
    expect(txt).not.toContain("$60.000");
    expect(txt).not.toContain("Alta de asociación");
  });

  it("un plan a medias muestra solo lo que tiene; sin montos no agrega nada", () => {
    const soloAlta = costoAnswer(EMPTY_BOT_FAQ, [doc({ fee_amount: 90000 })], plan({ expensa_monto: null }))!.join("\n");
    expect(soloAlta).toContain("Alta de asociación: $40.000");
    expect(soloAlta).not.toContain("Cuota de socio");
    expect(costoAnswer(EMPTY_BOT_FAQ, [], DEFAULT_PLAN)).toBeUndefined();
  });

  it("sin plan el bot responde como siempre", () => {
    expect(costoAnswer({ ...EMPTY_BOT_FAQ, consulta: "$30.000" }, [])!.join("\n")).not.toContain("Cuota de socio");
  });
});


describe("gestión del trámite opcional", () => {
  const base = { ...EMPTY_BOT_FAQ, consulta: "$60.000", cuota: "$20.000", confianza: "Somos…" };
  it("sin cobrar la gestión ya no se exige su valor", () => {
    expect(countMissingBotFaq({ ...base, gestion_cobra: false })).toBe(0);
    expect(countMissingBotFaq({ ...base, gestion_cobra: true })).toBe(1);
  });
  it("parseBotFaq: por defecto se cobra; con false se descarta el valor", () => {
    expect(parseBotFaq({ gestion: "$1" }).gestion_cobra).toBe(true);
    expect(parseBotFaq({ gestion_cobra: false, gestion: "$1" })).toMatchObject({ gestion_cobra: false, gestion: "" });
  });
  it("el bot aclara que no tiene costo y levanta el valor de la consulta", () => {
    const out = costoAnswer({ ...base, gestion_cobra: false }, [])!;
    expect(out.join("\n")).toContain("La gestión administrativa del trámite no tiene costo alguno. Solo tiene costo la consulta con el profesional de la salud: $60.000.");
    expect(out.join("\n")).not.toContain("Gestión del trámite:");
  });
});

describe("parseBotFaqExtra", () => {
  it("tolera basura", () => {
    for (const raw of [null, undefined, "x", 5, {}, { items: "x" }, { items: [null, 3, "a", [], { titulo: 1, respuesta: 2 }] }]) expect(parseBotFaqExtra(raw)).toEqual([]);
  });
  it("recorta, limpia caracteres de control y descarta entradas vacías", () => {
    const r = parseBotFaqExtra({
      items: [
        { titulo: "  Envíos\n ", respuesta: " Sí, enviamos.\u0007 " },
        { titulo: "Vacía", respuesta: "   " },
        { titulo: "  ", respuesta: "sin título" },
      ],
    });
    expect(r).toEqual([{ titulo: "Envíos", respuesta: "Sí, enviamos." }]);
  });
  it("respeta los límites de largo y de cantidad", () => {
    const [e] = parseBotFaqExtra({ items: [{ titulo: "t".repeat(100), respuesta: "r".repeat(900) }] });
    expect(e.titulo).toHaveLength(BOT_FAQ_EXTRA_LIMITS.titulo);
    expect(e.respuesta).toHaveLength(BOT_FAQ_EXTRA_LIMITS.respuesta);
    const many = Array.from({ length: 15 }, (_, i) => ({ titulo: `T${i}`, respuesta: `R${i}` }));
    expect(parseBotFaqExtra({ items: many })).toHaveLength(BOT_FAQ_EXTRA_LIMITS.max);
  });
});

describe("validateBotFaqExtra", () => {
  it("ignora filas vacías y sanea las demás", () => {
    const r = validateBotFaqExtra([{ titulo: " Envíos ", respuesta: " Sí. " }, { titulo: "", respuesta: " " }, null]);
    expect(r).toEqual({ items: [{ titulo: "Envíos", respuesta: "Sí." }], fieldErrors: {} });
  });
  it("avisa filas a medias y pasadas de largo, por índice", () => {
    const r = validateBotFaqExtra([{ titulo: "Solo título", respuesta: "" }, { titulo: "x".repeat(41), respuesta: "r".repeat(601) }, { titulo: "", respuesta: "sin título" }]);
    expect(Object.keys(r.fieldErrors).sort()).toEqual(["0.respuesta", "1.respuesta", "1.titulo", "2.titulo"]);
  });
  it("más de 10 filas cargadas es error", () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ titulo: `T${i}`, respuesta: "R" }));
    expect(validateBotFaqExtra(rows).fieldErrors.items).toBeTruthy();
  });
  it("entrada que no es lista => vacío", () => {
    expect(validateBotFaqExtra("x")).toEqual({ items: [], fieldErrors: {} });
  });
});

describe("planes mandan sobre la cuota cargada antes", () => {
  const plan = { slug: "a", nombre: "Plantín", gramos: 10, cuota: 120000, tono: "bronce", beneficios: [], geneticas: [], arte: null } as never;
  const viejo = { ...EMPTY_BOT_FAQ, consulta: "$60.000", cuota: "$40000", dispensa: "Dispensa mínima de 20 gramos, total $200.000." };

  it("costo y cuota no mezclan el modelo viejo con los planes", () => {
    const costo = costoAnswer(viejo, [], undefined, [plan])!.join("\n");
    expect(costo).toContain("Membresía mensual: $120.000");
    expect(costo).not.toContain("$40000");
    expect(costo).not.toContain("$200.000");
    const cuota = cuotaAnswer(viejo, undefined, costoAnswer(viejo, [], undefined, [plan]), [plan])!.join("\n");
    expect(cuota).toContain("Plantín");
    expect(cuota).not.toContain("20 gramos");
  });

  it("sin planes se mantiene el texto cargado", () => {
    expect(costoAnswer(viejo, [], undefined, [])!.join("\n")).toContain("$40000");
    expect(cuotaAnswer(viejo, undefined, undefined, [])!.join("\n")).toContain("20 gramos");
  });
});

describe("temas propios de la ONG", () => {
  it("solo ids permitidos y con largo válido", () => {
    expect(parseBotFaq({ temas: { envio: " Vía Cargo ", costo: "x", ubicacion: "y".repeat(601) } }).temas).toEqual({ envio: "Vía Cargo" });
    expect(parseBotFaq({ temas: "x" }).temas).toEqual({});
  });

  it("se resuelven en párrafos y pisan el genérico en temaMessage", async () => {
    const { resolveFaq } = await import("./faq-config");
    const { temaMessage } = await import("./flow");
    const faq = resolveFaq(parseBotFaq({ temas: { envio: "Va por Vía Cargo.\n\nSe abona en destino." } }), []);
    expect(faq.temas?.envio).toEqual(["Va por Vía Cargo.", "Se abona en destino."]);
    expect(temaMessage("envio", null, faq).body).toContain("Se abona en destino.");
    expect(temaMessage("envio", null, {}).body).not.toContain("Vía Cargo");
  });
});
