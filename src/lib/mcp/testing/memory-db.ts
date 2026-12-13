import { randomUUID } from "node:crypto";
import type { TenantDb } from "@/lib/tenant/db";

// Base en memoria para probar el módulo MCP sin Supabase: imita el filtro por ONG de getTenantDb y los comandos
// que usamos (select/insert/update/delete/upsert, eq/neq/in/is/lt/lte/gt/gte, order, limit, maybeSingle/single).
// Solo para tests.
type Row = Record<string, unknown>;
type Pred = (r: Row) => boolean;

const DEFAULTS: Record<string, () => Row> = {
  mcp_connections: () => ({ id: randomUUID(), status: "pendiente", request_count: 0, created_at: new Date().toISOString() }),
  mcp_audit: () => ({ id: randomUUID(), at: new Date().toISOString(), args_summary: {}, row_count: 0, duration_ms: 0 }),
  mcp_settings: () => ({ enabled: false, session_idle_min: 30, connection_idle_min: 15 }),
  panel_activity: () => ({ last_seen_at: new Date().toISOString() }),
  mcp_proposals: () => ({ id: randomUUID(), status: "pendiente", created_at: new Date().toISOString() }),
};

export type MemoryDb = { db: TenantDb; tables: Record<string, Row[]> };

export function memoryDb(tenantId: string, seed: Record<string, Row[]> = {}): MemoryDb {
  const tables: Record<string, Row[]> = {};
  for (const [t, rows] of Object.entries(seed)) tables[t] = rows.map((r) => ({ tenant_id: tenantId, ...r }));

  const from = (table: string) => {
    tables[table] ??= [];
    const preds: Pred[] = [(r) => r.tenant_id === tenantId];
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let patch: Row = {};
    let incoming: Row[] = [];
    let conflict: string[] = [];
    let wantRows = false;
    let order: { col: string; asc: boolean } | null = null;
    let max = Infinity;

    const exec = (): { data: unknown; error: unknown } => {
      const all = tables[table];
      const match = (r: Row) => preds.every((p) => p(r));
      if (op === "insert" || op === "upsert") {
        const out: Row[] = [];
        for (const raw of incoming) {
          const row: Row = { ...(DEFAULTS[table]?.() ?? {}), tenant_id: tenantId, ...raw };
          if (raw.tenant_id && raw.tenant_id !== tenantId) return { data: null, error: { message: "tenant distinto" } };
          const hit = op === "upsert" ? all.find((r) => conflict.every((c) => r[c] === row[c])) : undefined;
          if (hit) Object.assign(hit, raw);
          else {
            const dup = Object.entries(row).some(([k, v]) => k === "token_hash" && all.some((r) => r[k] === v));
            if (dup) return { data: null, error: { message: "duplicate key" } };
            all.push(row);
          }
          out.push(hit ?? row);
        }
        return { data: wantRows ? out : null, error: null };
      }
      if (op === "update") {
        const hit = all.filter(match);
        for (const r of hit) Object.assign(r, patch);
        return { data: wantRows ? hit : null, error: null };
      }
      if (op === "delete") {
        const hit = all.filter(match);
        tables[table] = all.filter((r) => !hit.includes(r));
        return { data: wantRows ? hit : null, error: null };
      }
      let rows = all.filter(match);
      if (order) rows = [...rows].sort((a, b) => (String(a[order!.col]) < String(b[order!.col]) ? -1 : 1) * (order!.asc ? 1 : -1));
      return { data: rows.slice(0, max).map((r) => ({ ...r })), error: null };
    };

    const b: Record<string, unknown> = {};
    const add = (name: string, f: (...a: never[]) => Pred) => {
      b[name] = (...a: unknown[]) => {
        preds.push((f as (...x: unknown[]) => Pred)(...a));
        return b;
      };
    };
    add("eq", (c: string, v: unknown) => (r) => r[c] === v);
    add("neq", (c: string, v: unknown) => (r) => r[c] !== v);
    add("in", (c: string, vs: unknown[]) => (r) => vs.includes(r[c]));
    add("is", (c: string, v: unknown) => (r) => (r[c] ?? null) === v);
    add("lt", (c: string, v: string) => (r) => String(r[c]) < v);
    add("lte", (c: string, v: string) => (r) => String(r[c]) <= v);
    add("gt", (c: string, v: string) => (r) => String(r[c]) > v);
    add("gte", (c: string, v: string) => (r) => String(r[c]) >= v);
    b.select = () => {
      if (op !== "select") wantRows = true;
      return b;
    };
    b.insert = (rows: Row | Row[]) => {
      op = "insert";
      incoming = Array.isArray(rows) ? rows : [rows];
      return b;
    };
    b.upsert = (rows: Row | Row[], o?: { onConflict?: string }) => {
      op = "upsert";
      incoming = Array.isArray(rows) ? rows : [rows];
      conflict = (o?.onConflict ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      return b;
    };
    b.update = (p: Row) => {
      op = "update";
      patch = p;
      return b;
    };
    b.delete = () => {
      op = "delete";
      return b;
    };
    b.order = (col: string, o?: { ascending?: boolean }) => {
      order = { col, asc: o?.ascending !== false };
      return b;
    };
    b.limit = (n: number) => {
      max = n;
      return b;
    };
    b.maybeSingle = async () => {
      const r = exec();
      return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : null, error: r.error };
    };
    b.single = async () => {
      const r = exec();
      const first = Array.isArray(r.data) ? r.data[0] : null;
      return first ? { data: first, error: null } : { data: null, error: r.error ?? { message: "no rows" } };
    };
    b.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(exec()).then(res, rej);
    return b;
  };

  return { db: { tenantId, from } as unknown as TenantDb, tables };
}
