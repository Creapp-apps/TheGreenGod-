import { describe, expect, test } from "vitest";
import { ATTENTION_BADGE, ATTENTION_BANNER } from "./inbox-copy";

describe("textos de atención pendiente", () => {
  test("la insignia y el aviso dicen «Requiere atención»", () => {
    expect(ATTENTION_BADGE).toBe("Requiere atención");
    expect(ATTENTION_BANNER).toBe(
      'Requiere atención: el bot derivó este caso a una persona y nadie lo tomó. Usá "Tomar" o asignalo.',
    );
  });
  test("no queda la palabra «Handoff» a la vista", () => {
    expect(`${ATTENTION_BADGE} ${ATTENTION_BANNER}`).not.toMatch(/handoff/i);
  });
});
