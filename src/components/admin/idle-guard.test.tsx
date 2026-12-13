import { describe, expect, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { IdleGuard } from "./idle-guard";

describe("IdleGuard", () => {
  test("al montar no muestra nada: el aviso aparece solo cerca del límite", () => {
    expect(renderToStaticMarkup(<IdleGuard limitMin={30} />)).toBe("");
  });
});
