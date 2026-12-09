import { describe, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { COPY } from "./copy";
import {
  confirmMessage, isStalePending, PENDING_NO, PENDING_TTL_MS, PENDING_YES, resolvePending,
} from "./pending";
import type { BotSession } from "./state-machine";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const at = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();
const sess = (over: Partial<BotSession> = {}): BotSession => ({
  state: "menu", retries: 0, consent: false, answers: {},
  pending: { optionId: "asociarme", label: "Quiero asociarme", state: "menu", at: at(1000) },
  ...over,
});

describe("resolvePending", () => {
  test.each([["sí"], ["si"], ["Sii"], ["dale"], ["OK"], ["1"]])("texto %s confirma", (text) => {
    expect(resolvePending(sess(), { text }, NOW)).toEqual({ kind: "confirmed", optionId: "asociarme" });
  });
  test("botón PENDING_YES confirma", () => {
    expect(resolvePending(sess(), { optionId: PENDING_YES }, NOW)).toEqual({ kind: "confirmed", optionId: "asociarme" });
  });
  test.each([["no"], ["No"], ["2"]])("texto %s rechaza", (text) => {
    expect(resolvePending(sess(), { text }, NOW)).toEqual({ kind: "declined" });
  });
  test("botón PENDING_NO rechaza", () => {
    expect(resolvePending(sess(), { optionId: PENDING_NO }, NOW)).toEqual({ kind: "declined" });
  });
  test("otro texto se ignora", () => {
    expect(resolvePending(sess(), { text: "quiero un turno" }, NOW)).toEqual({ kind: "ignore" });
    expect(resolvePending(sess(), {}, NOW)).toEqual({ kind: "ignore" });
  });
  test("sin pending se ignora", () => {
    expect(resolvePending(sess({ pending: undefined }), { optionId: PENDING_YES }, NOW)).toEqual({ kind: "ignore" });
  });
  test("estado distinto se ignora", () => {
    expect(resolvePending(sess({ state: "a_dni" }), { optionId: PENDING_YES }, NOW)).toEqual({ kind: "ignore" });
  });
  test("vencido se ignora", () => {
    const s = sess({ pending: { optionId: "x", label: "X", state: "menu", at: at(PENDING_TTL_MS + 1) } });
    expect(resolvePending(s, { text: "si" }, NOW)).toEqual({ kind: "ignore" });
  });
});

describe("isStalePending", () => {
  test("sin pending: false", () => expect(isStalePending(sess({ pending: undefined }), NOW)).toBe(false));
  test("reciente: false", () => expect(isStalePending(sess(), NOW)).toBe(false));
  test("justo en el TTL: false; pasado: true", () => {
    const p = (ms: number) => sess({ pending: { optionId: "x", label: "X", state: "menu", at: at(ms) } });
    expect(isStalePending(p(PENDING_TTL_MS), NOW)).toBe(false);
    expect(isStalePending(p(PENDING_TTL_MS + 1), NOW)).toBe(true);
  });
  test("fecha ilegible: true", () => {
    expect(isStalePending(sess({ pending: { optionId: "x", label: "X", state: "menu", at: "nope" } }), NOW)).toBe(true);
  });
});

test("confirmMessage", () => {
  expect(confirmMessage("Quiero asociarme")).toEqual({
    body: COPY.interprete.confirmar("Quiero asociarme"),
    buttons: [
      { id: PENDING_YES, title: COPY.interprete.si },
      { id: PENDING_NO, title: COPY.interprete.no },
    ],
  });
});
