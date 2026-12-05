import { describe, expect, test } from "vitest";
import { sumAjustesPending } from "./ajustes-total";

describe("sumAjustesPending", () => {
  test("el total suma documentos y marca", () => {
    expect(sumAjustesPending(13, 4)).toEqual({ docs: 13, brand: 4, total: 17 });
  });
  test("sin pendientes", () => {
    expect(sumAjustesPending(0, 0).total).toBe(0);
  });
});
