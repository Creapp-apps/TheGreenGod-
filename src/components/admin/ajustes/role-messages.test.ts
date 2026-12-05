import { describe, expect, test } from "vitest";
import { roleErrorMessage } from "./role-messages";

describe("roleErrorMessage", () => {
  // setUserActive devuelve `error` si el perfil cambió pero el bloqueo del login (ban de Auth o
  // tenant_users.disabled_at) no se pudo aplicar: la tabla muestra este aviso y no refresca, así que el mismo
  // botón reintenta el mismo cambio.
  test("`error` (bloqueo a medias, fallo genérico) pide reintentar", () => {
    expect(roleErrorMessage("error")).toBe("No pudimos completar la acción. Probá de nuevo.");
  });
  test("un código conocido tiene su propio texto", () => {
    expect(roleErrorMessage("ultimo_presidente")).toBe("Tiene que quedar al menos un Presidente activo.");
  });
});
