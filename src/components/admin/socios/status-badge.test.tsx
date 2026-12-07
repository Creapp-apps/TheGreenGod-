import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("server-only", () => ({}));

import { StatusBadge } from "./members-table";

describe("StatusBadge", () => {
  test("en_alta se muestra como «En alta»", () => {
    expect(renderToStaticMarkup(<StatusBadge status="en_alta" />)).toContain("En alta");
  });
  test("activo e inactivo siguen igual", () => {
    expect(renderToStaticMarkup(<StatusBadge status="activo" />)).toContain("Activo");
    expect(renderToStaticMarkup(<StatusBadge status="inactivo" />)).toContain("Inactivo");
  });
});
