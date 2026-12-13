import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { dueReminder } from "./terms-reminders";
import { TERMS_STEPS, termsWhatsAppText } from "./messages";
import { reprocannTermsEmail } from "@/lib/mail/templates";

const H = 3_600_000;
const entry = "2026-12-01T12:00:00Z";
const at = (h: number) => new Date(new Date(entry).getTime() + h * H);

describe("dueReminder", () => {
  it("antes de 24 h no toca nada", () => expect(dueReminder(entry, at(23), new Set())).toBeNull());
  it("a las 24 h toca el recordatorio 1, una sola vez", () => {
    expect(dueReminder(entry, at(24), new Set())).toBe("recordatorio1");
    expect(dueReminder(entry, at(30), new Set(["recordatorio1"]))).toBeNull();
  });
  it("a las 72 h toca el 2 aunque no haya salido el 1", () => {
    expect(dueReminder(entry, at(72), new Set())).toBe("recordatorio2");
    expect(dueReminder(entry, at(80), new Set(["recordatorio1"]))).toBe("recordatorio2");
    expect(dueReminder(entry, at(80), new Set(["recordatorio1", "recordatorio2"]))).toBeNull();
  });
});

describe("textos del aviso de términos", () => {
  it("WhatsApp: saluda por nombre, numera los pasos y pide confirmar", () => {
    const t = termsWhatsAppText("Ana María Gómez", "inicial");
    expect(t).toContain("Hola Ana.");
    TERMS_STEPS.forEach((s, i) => expect(t).toContain(`${i + 1}. ${s}`));
    expect(t).toContain("Listo");
  });
  it("mail: versión simple, sin imágenes ni botón, con los pasos", () => {
    const m = reprocannTermsEmail({ orgName: "ONG <X>", intro: "Intro", steps: TERMS_STEPS });
    expect(m.subject).toMatch(/no avanza/);
    expect(m.html).not.toMatch(/<img|<table/);
    expect(m.html).toContain("ONG &lt;X&gt;");
    expect(m.text).toContain("1. ");
  });
});
