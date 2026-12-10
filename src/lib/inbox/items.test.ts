import { describe, expect, it } from "vitest";
import {
  conversationToItem,
  leadToItem,
  mergeInbox,
  matchesTab,
  itemAssignedTo,
  type ConvRow,
  type LeadRowLike,
} from "./items";

const conv = (over: Partial<ConvRow> = {}): ConvRow => ({
  id: "c1",
  channel: "instagram",
  external_id: "ext1",
  contact_name: "Juana",
  contact_handle: "@juana",
  last_message_at: "2026-01-02T10:00:00.000Z",
  last_message_preview: "Hola",
  last_inbound_at: "2026-01-02T10:00:00.000Z",
  unread: 2,
  bot_active: true,
  handled_by: "bot",
  assigned_to: null,
  lead_id: "l9",
  lead: { status: "handoff", classification: null, converted_member_id: null, channel_source: "instagram" },
  ...over,
});

const lead = (over: Partial<LeadRowLike> = {}): LeadRowLike => ({
  id: "lw1",
  status: "nuevo",
  classification: null,
  channel_source: "asociacion",
  created_at: "2026-01-03T10:00:00.000Z",
  converted_member_id: null,
  contact: { display_name: "Pedro Web", phone: "11", email: "p@x.com" },
  assignee: null,
  ...over,
});

describe("normalizadores InboxItem", () => {
  it("conversationToItem mapea last_message_at→at y contact_name→name", () => {
    const it = conversationToItem(conv());
    expect(it.kind).toBe("conversation");
    expect(it.at).toBe("2026-01-02T10:00:00.000Z");
    expect(it.name).toBe("Juana");
    expect(it.needs_attention).toBe(true); // handoff sin asignar
  });

  it("conversationToItem cae a handle/external si no hay nombre", () => {
    expect(conversationToItem(conv({ contact_name: null })).name).toBe("@juana");
  });

  it("leadToItem mapea created_at→at y display_name→name", () => {
    const it = leadToItem(lead());
    expect(it.kind).toBe("lead");
    expect(it.at).toBe("2026-01-03T10:00:00.000Z");
    expect(it.name).toBe("Pedro Web");
    expect(it.channel_source).toBe("asociacion");
  });
});

describe("mergeInbox", () => {
  it("intercala por fecha descendente real", () => {
    const merged = mergeInbox([conversationToItem(conv()), leadToItem(lead())]);
    // lead (03) va antes que conversación (02)
    expect(merged.map((i) => i.id)).toEqual(["lw1", "c1"]);
  });
});

describe("matchesTab", () => {
  const ci = conversationToItem(conv());
  const li = leadToItem(lead());
  it("web agrupa leads, no conversaciones", () => {
    expect(matchesTab(li, "web")).toBe(true);
    expect(matchesTab(ci, "web")).toBe(false);
  });
  it("canal agrupa su conversación, no leads", () => {
    expect(matchesTab(ci, "instagram")).toBe(true);
    expect(matchesTab(li, "instagram")).toBe(false);
  });
  it("todos agrupa ambos", () => {
    expect(matchesTab(ci, "todos")).toBe(true);
    expect(matchesTab(li, "todos")).toBe(true);
  });
});

describe("itemAssignedTo", () => {
  it("devuelve el assigned del ítem", () => {
    expect(itemAssignedTo(conversationToItem(conv({ assigned_to: "u1" })))).toBe("u1");
    expect(itemAssignedTo(leadToItem(lead({ assignee: { id: "u2", full_name: "A" } })))).toBe("u2");
  });
});

describe("destacados", () => {
  it("starred_at pasa al ítem (null si la fila no lo trae)", () => {
    expect(conversationToItem(conv({ starred_at: "2026-01-02T11:00:00.000Z" })).starred_at).toBe("2026-01-02T11:00:00.000Z");
    expect(conversationToItem(conv()).starred_at).toBeNull();
  });
});
