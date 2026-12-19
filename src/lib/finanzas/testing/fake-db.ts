// Base de datos en memoria para probar acciones del módulo contable sin Supabase. Solo test.
// Soporta lo que usan las acciones: select/insert/update/delete + eq/neq/in/gte/lte/lt/gt/not/is/order/limit/maybeSingle/single.
export type Row = Record<string, unknown>;
type Err = { code: string; message: string } | null;

export type FakeDb = {
  db: { from: (table: string) => unknown };
  tables: Record<string, Row[]>;
  /** Cada insert/update/delete hecho, en orden (para afirmar sobre lo escrito). */
  writes: { op: "insert" | "update" | "delete"; table: string; rows: Row[] }[];
};

let seq = 0;
const newId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

/** `uniques`: por tabla, listas de columnas que no pueden repetirse (un conflicto devuelve error 23505 como Postgres). */
export function makeFakeDb(seed: Record<string, Row[]> = {}, uniques: Record<string, string[][]> = {}): FakeDb {
  const tables: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) tables[k] = v.map((r) => ({ ...r }));
  const writes: FakeDb["writes"] = [];
  const rowsOf = (t: string) => (tables[t] ??= []);

  const from = (table: string) => {
    type Filter = (r: Row) => boolean;
    let filters: Filter[] = [];
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row[] = [];
    let patch: Row = {};
    let orderBy: { col: string; asc: boolean } | null = null;
    let lim: number | null = null;
    let returning = false;
    let head = false;
    let wantCount = false;

    const run = (): { data: unknown; error: Err; count?: number } => {
      if (op === "insert") {
        const done: Row[] = [];
        for (const r of payload) {
          const row: Row = { id: newId(), ...r };
          for (const cols of uniques[table] ?? []) {
            if (cols.every((c) => row[c] != null) && rowsOf(table).some((x) => cols.every((c) => x[c] === row[c]))) {
              return { data: null, error: { code: "23505", message: `duplicate key (${cols.join(",")})` } };
            }
          }
          rowsOf(table).push(row);
          done.push(row);
        }
        writes.push({ op, table, rows: done.map((r) => ({ ...r })) });
        return { data: returning ? done.map((r) => ({ ...r })) : null, error: null };
      }
      const hit = rowsOf(table).filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        for (const r of hit) Object.assign(r, patch);
        writes.push({ op, table, rows: hit.map((r) => ({ ...r })) });
        return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
      }
      if (op === "delete") {
        tables[table] = rowsOf(table).filter((r) => !hit.includes(r));
        writes.push({ op, table, rows: hit });
        return { data: returning ? hit : null, error: null };
      }
      // Copias, como una base real: leer una fila no la deja atada a lo que se escriba después.
      let out = hit.map((r) => ({ ...r }));
      if (orderBy) {
        const { col, asc } = orderBy;
        out.sort((a, b) => (a[col]! < b[col]! ? -1 : a[col]! > b[col]! ? 1 : 0) * (asc ? 1 : -1));
      }
      if (lim != null) out = out.slice(0, lim);
      return { data: head ? null : out, error: null, ...(wantCount ? { count: hit.length } : {}) };
    };

    const b: Record<string, unknown> = {
      select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
        if (op !== "select") returning = true;
        head = !!opts?.head;
        wantCount = !!opts?.count;
        return b;
      },
      insert: (rows: Row | Row[]) => {
        op = "insert";
        payload = Array.isArray(rows) ? rows : [rows];
        return b;
      },
      update: (p: Row) => {
        op = "update";
        patch = p;
        return b;
      },
      delete: () => {
        op = "delete";
        return b;
      },
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
      in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), b),
      gte: (c: string, v: unknown) => (filters.push((r) => (r[c] as string) >= (v as string)), b),
      lte: (c: string, v: unknown) => (filters.push((r) => (r[c] as string) <= (v as string)), b),
      gt: (c: string, v: unknown) => (filters.push((r) => (r[c] as string) > (v as string)), b),
      lt: (c: string, v: unknown) => (filters.push((r) => (r[c] as string) < (v as string)), b),
      not: (c: string, o: string, v: unknown) => (filters.push((r) => (o === "is" && v === null ? r[c] != null : r[c] !== v)), b),
      is: (c: string, v: unknown) => (filters.push((r) => (v === null ? r[c] == null : r[c] === v)), b),
      order: (col: string, o?: { ascending?: boolean }) => ((orderBy = { col, asc: o?.ascending !== false }), b),
      limit: (n: number) => ((lim = n), b),
      maybeSingle: async () => {
        const r = run();
        const d = r.data as Row[] | null;
        return { data: d?.[0] ?? null, error: r.error };
      },
      single: async () => {
        const r = run();
        const d = r.data as Row[] | null;
        return { data: d?.[0] ?? null, error: r.error ?? (d?.length ? null : { code: "PGRST116", message: "no rows" }) };
      },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  return { db: { from }, tables, writes };
}
