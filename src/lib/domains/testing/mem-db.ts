import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

// Base en memoria con la forma del cliente de Supabase que usa el servicio (select/insert/update/delete/rpc + filtros).
type R = Record<string, unknown>;
export function memDb() {
  const rows: R[] = [];
  const rpcCalls: string[] = [];
  let n = 0;
  // inyección de fallas: devuelve true para que ese write falle
  const ctl: { failWhen: ((op: string, payload?: R) => boolean) | null } = { failWhen: null };
  const builder = (op: string, payload?: R, opts?: { head?: boolean }) => {
    const filters: ((r: R) => boolean)[] = [];
    let inserted: R | null = null;
    const matching = () => rows.filter((r) => filters.every((f) => f(r)));
    const run = (): { data: unknown; error: { code?: string } | null; count?: number } => {
      if (ctl.failWhen?.(op, payload)) return { data: null, error: { code: "XX000" } };
      if (op === "insert") {
        if (rows.some((r) => r.hostname === payload!.hostname)) return { data: null, error: { code: "23505" } };
        inserted = { id: `d${++n}`, updated_at: new Date().toISOString(), is_primary: false, verified_at: null, last_checked_at: null, dns_records: [], ...payload };
        rows.push(inserted);
        return { data: inserted, error: null };
      }
      const m = matching();
      if (op === "update") {
        m.forEach((r) => Object.assign(r, payload, { updated_at: new Date().toISOString() }));
        return { data: m.map((r) => ({ ...r })), error: null };
      }
      if (op === "delete") {
        m.forEach((r) => rows.splice(rows.indexOf(r), 1));
        return { data: null, error: null };
      }
      return { data: opts?.head ? null : m, error: null, count: m.length };
    };
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      maybeSingle: async () => {
        const r = run();
        return { ...r, data: (r.data as R[])[0] ?? null };
      },
      single: async () => run(),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  const client = {
    from: () => ({
      select: (_c: string, o?: { head?: boolean }) => builder("select", undefined, o),
      insert: (p: R) => builder("insert", p),
      update: (p: R) => builder("update", p),
      delete: () => builder("delete"),
    }),
    // imita la función SQL real: NO valida la ONG
    rpc: async (_fn: string, a: { p_domain_id: string }) => {
      rpcCalls.push(a.p_domain_id);
      const t = rows.find((r) => r.id === a.p_domain_id);
      if (!t) return { error: { code: "P0002" } };
      rows.filter((r) => r.tenant_id === t.tenant_id).forEach((r) => (r.is_primary = r.id === a.p_domain_id));
      return { error: null };
    },
  };
  return { db: client as unknown as SupabaseClient<Database>, rows, rpcCalls, ctl };
}
