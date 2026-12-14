import { describe, expect, test } from "vitest";
import { isAuthorizePath, safeNext } from "./oauth-next";

describe("safeNext", () => {
  test("solo el pedido de autorización propio", () => {
    expect(safeNext("/admin/mcp/autorizar?client_id=a&state=b")).toBe("/admin/mcp/autorizar?client_id=a&state=b");
    for (const v of ["https://evil.com", "//evil.com", "/admin", "/admin/mcp/autorizar/../x", "/admin/mcp/autorizarx", "/admin/mcp/autorizar?\\x", "/admin/mcp/autorizar?a b", 5, null]) expect(safeNext(v)).toBeNull();
    expect(safeNext(`/admin/mcp/autorizar?${"a".repeat(2000)}`)).toBeNull();
    expect(isAuthorizePath("/admin/mcp/autorizar")).toBe(true);
    expect(isAuthorizePath("/admin/mcp")).toBe(false);
  });
});
