import { describe, expect, it } from "vitest";
import { activeFilterKeys, buildLeadsQuery, relativeTime } from "./query";

describe("buildLeadsQuery", () => {
  it("setea filtro y resetea page", () => {
    expect(buildLeadsQuery({ page: "3", status: "nuevo" }, { channel: "web" })).toBe(
      "status=nuevo&channel=web",
    );
  });
  it("borra clave vacía", () => {
    expect(buildLeadsQuery({ q: "ana" }, { q: "" })).toBe("");
  });
  it("respeta page explícito y omite page=1", () => {
    expect(buildLeadsQuery({ status: "nuevo" }, { page: "2" })).toBe("status=nuevo&page=2");
    expect(buildLeadsQuery({}, { page: "1" })).toBe("");
  });
});

describe("activeFilterKeys", () => {
  it("ignora page y vacíos", () => {
    expect(activeFilterKeys({ page: "2", status: "nuevo", q: undefined })).toEqual(["status"]);
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-11-29T12:00:00Z");
  it("ahora", () => expect(relativeTime("2026-11-29T11:59:30Z", now)).toBe("ahora"));
  it("minutos", () => expect(relativeTime("2026-11-29T11:55:00Z", now)).toMatch(/5 min/));
  it("días", () => expect(relativeTime("2026-11-27T12:00:00Z", now)).toMatch(/anteayer|2 días/));
});
