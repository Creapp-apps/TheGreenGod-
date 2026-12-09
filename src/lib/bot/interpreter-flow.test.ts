import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { mergeTemaRespuesta } from "./interpreter-flow";
import type { OutMessage } from "./out-message";

const btn: OutMessage = { body: "Texto fijo largo\n\nVer más: https://ong.example/x", buttons: [{ id: "a", title: "A" }] };

describe("mergeTemaRespuesta", () => {
  it("un solo mensaje con botones: cuerpo = respuesta + enlace, botones intactos", () => {
    expect(mergeTemaRespuesta([btn], "Respuesta.")).toEqual([{ ...btn, body: "Respuesta.\n\nVer más: https://ong.example/x" }]);
  });
  it("más de un mensaje => null (queda el comportamiento de siempre)", () => {
    expect(mergeTemaRespuesta([{ body: "uno" }, btn], "Respuesta.")).toBeNull();
  });
  it("sin mensajes o sin botones/lista => null", () => {
    expect(mergeTemaRespuesta([], "R.")).toBeNull();
    expect(mergeTemaRespuesta([{ body: "solo texto" }], "R.")).toBeNull();
  });
});
