import { describe, expect, it } from "vitest";
import { appendLog, DJ_LOG_MAX, djLinkStatus } from "./dj-estado";

const now = new Date("2026-12-12T20:00:00Z");
const later = "2026-12-14T20:00:00Z";
const before = "2026-12-10T20:00:00Z";

describe("djLinkStatus", () => {
  it("sin fila: sin generar", () => expect(djLinkStatus(null, null, now).estado).toBe("sin_generar"));
  it("firmada gana sobre todo lo demás", () => expect(djLinkStatus({ token_hash: "x", expires_at: later }, "2026-12-11T10:00:00Z", now).estado).toBe("firmada"));
  it("con enlace y plazo por delante: vigente", () => expect(djLinkStatus({ token_hash: "x", expires_at: later }, null, now).estado).toBe("vigente"));
  it("con enlace y plazo cumplido: vencida", () => expect(djLinkStatus({ token_hash: "x", expires_at: before }, null, now).estado).toBe("vencida"));
  it("sin enlace y con baja: dada de baja", () => expect(djLinkStatus({ token_hash: null, link_revoked_at: before }, null, now).estado).toBe("dada_de_baja"));
  it("sin enlace por 5 códigos erróneos: bloqueada", () => expect(djLinkStatus({ token_hash: null, code_attempts: 5 }, null, now).estado).toBe("bloqueada"));
  it("sin enlace ni baja: sin generar", () => expect(djLinkStatus({ token_hash: null }, null, now).estado).toBe("sin_generar"));
  it("ignora eventos mal formados", () => expect(djLinkStatus({ link_log: [{ e: "generado", at: before }, 5, null] }, null, now).eventos).toHaveLength(1));
});

describe("appendLog", () => {
  it("conserva solo los últimos eventos", () => {
    let log: unknown = [];
    for (let i = 0; i < DJ_LOG_MAX + 5; i++) log = appendLog(log, { e: "generado", at: `2026-12-12T00:00:${String(i % 60).padStart(2, "0")}Z` });
    expect(Array.isArray(log) && log.length).toBe(DJ_LOG_MAX);
  });
});
