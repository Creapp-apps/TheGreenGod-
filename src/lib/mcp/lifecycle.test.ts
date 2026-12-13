import { describe, expect, test } from "vitest";
import { checkConnection } from "./lifecycle";
import { DEFAULT_LIMITS } from "./limits";
import type { ConnectionRow } from "./types";

const NOW = new Date("2026-12-13T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const base: ConnectionRow = {
  id: "c1", tenant_id: "t1", user_id: "u1", label: "Claude", status: "activa", token_hash: "h", created_at: ago(5),
  pending_expires_at: ago(-5), authorized_at: ago(5), consent_version: "v1", auth_ip: null, auth_user_agent: null,
  web_session_id: "s1", last_used_at: ago(1), last_used_ip: null, last_client: null, request_count: 3, ended_at: null, end_reason: null, ended_by: null,
};
const web = (min: number) => new Date(NOW.getTime() - min * 60_000);
const run = (c: Partial<ConnectionRow>, seen: Date | null = web(1)) => checkConnection({ ...base, ...c }, seen, NOW, DEFAULT_LIMITS);

describe("checkConnection", () => {
  test("pendiente vigente → pendiente", () => expect(run({ status: "pendiente", authorized_at: null })).toEqual({ ok: false, reason: "pendiente" }));
  test("pendiente pasada su vencimiento → pendiente_vencida", () =>
    expect(run({ status: "pendiente", authorized_at: null, pending_expires_at: ago(1) })).toEqual({ ok: false, reason: "pendiente_vencida" }));
  test("revocada o vencida → ya_terminada", () => {
    expect(run({ status: "revocada" })).toEqual({ ok: false, reason: "ya_terminada" });
    expect(run({ status: "vencida" })).toEqual({ ok: false, reason: "ya_terminada" });
  });
  test("conexión sin pedidos hace más de 15 min → inactividad_mcp (15 todavía vale)", () => {
    expect(run({ last_used_at: ago(16) })).toEqual({ ok: false, reason: "inactividad_mcp" });
    expect(run({ last_used_at: ago(15) })).toEqual({ ok: true });
  });
  test("sesión web sin actividad hace más de 30 min → inactividad_web (30 todavía vale)", () => {
    expect(run({}, web(31))).toEqual({ ok: false, reason: "inactividad_web" });
    expect(run({}, web(30))).toEqual({ ok: true });
  });
  test("sin registro de actividad web → inactividad_web", () => expect(run({}, null)).toEqual({ ok: false, reason: "inactividad_web" }));
  test("más de 8 h desde la autorización → vida_maxima", () => {
    expect(run({ authorized_at: ago(481), last_used_at: ago(1) })).toEqual({ ok: false, reason: "vida_maxima" });
    expect(run({ authorized_at: ago(480), last_used_at: ago(1) })).toEqual({ ok: true });
  });
  test("precedencia: vida_maxima > inactividad_web > inactividad_mcp", () => {
    expect(run({ authorized_at: ago(600), last_used_at: ago(60) }, web(60))).toEqual({ ok: false, reason: "vida_maxima" });
    expect(run({ last_used_at: ago(60) }, web(60))).toEqual({ ok: false, reason: "inactividad_web" });
  });
  test("sin last_used_at usa authorized_at", () => {
    expect(run({ last_used_at: null, authorized_at: ago(20) })).toEqual({ ok: false, reason: "inactividad_mcp" });
    expect(run({ last_used_at: null, authorized_at: ago(2) })).toEqual({ ok: true });
  });
  test("todo dentro de los límites → ok", () => expect(run({})).toEqual({ ok: true }));
});
