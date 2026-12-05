import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { localEnv } from "./rest";

// Filas "frescas": copia de la fila sembrada de una ONG con valores nuevos en TODA columna con unicidad
// (sacada de pg_index, no escrita a mano). Así un insert solo puede fallar por la RLS: no por unicidad,
// FK (los padres son de la misma ONG) ni exclusión. Los padres que una unicidad necesita nuevos se crean
// como postgres en la misma ONG.

type Col = { type: string; enumVals: string[] | null; checked: boolean; fkParent: string | null };
export type SchemaInfo = {
  pk: Record<string, string>;
  cols: Record<string, Record<string, Col>>;
  /** columnas (sin tenant_id) de cada índice único que no es la PK ni (tenant_id, id) */
  uniques: Record<string, string[][]>;
};

/**
 * Columna de la clave primaria sin contar tenant_id: `id` en casi todas, `key` en business_settings
 * (pk tenant_id, key) y `auth_user_id` en tenant_users.
 */
export async function pkColumn(db: Client, table: string): Promise<string> {
  const { rows } = await db.query<{ col: string }>(
    `select a.attname::text col from pg_index x
       join pg_attribute a on a.attrelid = x.indrelid and a.attnum = any(x.indkey)
      where x.indrelid = $1::regclass and x.indisprimary and a.attname <> 'tenant_id'`,
    [`public.${table}`],
  );
  // tenant_branding (0044): 1:1 con la ONG, la clave primaria es solo tenant_id
  if (rows.length === 0 && table === "tenant_branding") return "tenant_id";
  if (rows.length !== 1) throw new Error(`${table}: pk sin una única columna fuera de tenant_id`);
  return rows[0].col;
}

export async function loadSchemaInfo(db: Client, tables: string[]): Promise<SchemaInfo> {
  const info: SchemaInfo = { pk: {}, cols: {}, uniques: {} };
  for (const t of tables) {
    const { rows: cols } = await db.query<{ name: string; type: string }>(
      "select column_name name, data_type type from information_schema.columns where table_schema='public' and table_name=$1",
      [t],
    );
    info.cols[t] = {};
    for (const c of cols) info.cols[t][c.name] = { type: c.type, enumVals: null, checked: false, fkParent: null };
    info.pk[t] = await pkColumn(db, t);
    const { rows: checks } = await db.query<{ col: string; def: string }>(
      `select a.attname col, pg_get_constraintdef(k.oid) def from pg_constraint k
       join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey)
       where k.contype = 'c' and k.conrelid = $1::regclass`,
      [`public.${t}`],
    );
    for (const c of checks) {
      const col = info.cols[t][c.col];
      col.checked = true;
      const m = c.def.match(/= ANY \(ARRAY\[(.*)\]\)\)\)$/);
      if (m) col.enumVals = [...m[1].matchAll(/'([^']*)'::text/g)].map((x) => x[1]);
    }
    // FK simples de negocio: (tenant_id, col) -> (tenant_id, id) del padre
    const { rows: fks } = await db.query<{ col: string; parent: string }>(
      `select a.attname col, p.relname parent from pg_constraint k
       join pg_class p on p.oid = k.confrelid
       join pg_attribute a on a.attrelid = k.conrelid and a.attnum = any(k.conkey) and a.attname <> 'tenant_id'
       where k.contype = 'f' and k.conrelid = $1::regclass and p.relnamespace = 'public'::regnamespace and p.relname <> 'tenants'`,
      [`public.${t}`],
    );
    for (const f of fks) info.cols[t][f.col].fkParent = f.parent;
    const { rows: idx } = await db.query<{ cols: string[] }>(
      `select array(select a.attname::text from unnest(x.indkey) k join pg_attribute a on a.attrelid = x.indrelid and a.attnum = k) cols
       from pg_index x where x.indrelid = $1::regclass and x.indisunique and not x.indisprimary`,
      [`public.${t}`],
    );
    // sin las que se reducen a la pk: (tenant_id, id) o (tenant_id, auth_user_id) ya son nuevas en cada fila fresca
    info.uniques[t] = idx
      .map((r) => r.cols.filter((c) => c !== "tenant_id"))
      .filter((c) => c.length && !(c.length === 1 && c[0] === info.pk[t]));
  }
  return info;
}

const hex = () => randomBytes(4).toString("hex");

export class Fresh {
  constructor(
    private db: Client,
    private info: SchemaInfo,
    private seedIds: (tenantId: string, table: string) => string,
  ) {}

  private async seedRow(tenantId: string, t: string): Promise<Record<string, unknown>> {
    const pk = this.info.pk[t];
    const { rows } = await this.db.query(`select to_jsonb(x) j from public.${t} x where ${pk} = $1`, [this.seedIds(tenantId, t)]);
    if (!rows[0]) throw new Error(`sin fila sembrada de ${t} en ${tenantId}`);
    return rows[0].j;
  }

  /**
   * Fila nueva de `t` en la ONG `tenantId`, lista para insertar. `taken` reserva valores de enumeraciones
   * entre filas generadas que todavía no se insertaron (p. ej. dos cajas en un mismo insert masivo).
   */
  async row(tenantId: string, t: string, taken: Set<string> = new Set()): Promise<Record<string, unknown>> {
    const row = { ...(await this.seedRow(tenantId, t)) };
    const pk = this.info.pk[t];
    row[pk] = pk === "key" ? `fresh_${hex()}` : randomUUID();
    row.tenant_id = tenantId;
    delete row.ticket_number; // lo asigna el trigger por ONG
    if (t === "profiles") {
      // Explícito: profiles.id es FK a auth.users. Se crea una cuenta real sin perfil (sin app_metadata y con
      // 2+ ONG activas handle_new_user no crea perfil). El email cae en la limpieza de cleanupTenants.
      row.id = await this.authUserWithoutProfile();
      row.role = "paciente";
      row.doctor_id = null;
    }
    if (t === "tenant_users") {
      // Explícito: tenant_users.auth_user_id (pk) es FK a auth.users → una cuenta real nueva, sin perfil.
      row.auth_user_id = await this.authUserWithoutProfile();
    }
    if (t === "appointments") {
      // Explícito: appointments_no_overlap (exclusión por médico y horario) → un horario libre al azar.
      const start = Date.UTC(2040, 0, 1) + Math.floor(Math.random() * 2_000_000) * 30 * 60_000;
      row.starts_at = new Date(start).toISOString();
      row.ends_at = new Date(start + 15 * 60_000).toISOString();
    }
    for (const cols of this.info.uniques[t]) await this.freshen(tenantId, t, row, cols, taken);
    return row;
  }

  /** Cambia una columna del índice único para que la fila no choque con ninguna existente. */
  private async freshen(tenantId: string, t: string, row: Record<string, unknown>, cols: string[], taken: Set<string>) {
    // con alguna columna en null el índice único no choca (null es distinto de todo): no hace falta cambiar nada
    if (cols.some((c) => row[c] === null || row[c] === undefined)) return;
    const meta = cols.map((c) => [c, this.info.cols[t][c]] as const);
    const freeText = meta.find(([, m]) => m.type === "text" && !m.checked && !m.fkParent);
    if (freeText) {
      row[freeText[0]] = `${row[freeText[0]] ?? "f"}${hex()}`;
      return;
    }
    if (cols.includes("ticket_number")) return; // asignado por trigger
    const fk = meta.find(([, m]) => m.fkParent);
    if (fk) {
      row[fk[0]] = await this.parent(tenantId, fk[1].fkParent!);
      return;
    }
    const en = meta.find(([, m]) => m.enumVals);
    if (en) {
      const { rows } = await this.db.query(`select distinct ${en[0]} v from public.${t} where tenant_id = $1`, [tenantId]);
      const used = new Set(rows.map((r) => r.v));
      const v = en[1].enumVals!.find((x) => !used.has(x) && !taken.has(`${tenantId}:${t}:${en[0]}:${x}`));
      if (!v) throw new Error(`sin valor libre para ${t}.${en[0]} en ${tenantId}`);
      taken.add(`${tenantId}:${t}:${en[0]}:${v}`);
      row[en[0]] = v;
      return;
    }
    const checkedText = meta.find(([, m]) => m.type === "text");
    if (checkedText) {
      // texto con CHECK de formato (p. ej. org_documents.file_path empieza por la ONG): se agrega un sufijo
      row[checkedText[0]] = `${row[checkedText[0]]}${hex()}`;
      return;
    }
    throw new Error(`no sé generar un valor único para ${t}(${cols.join(",")})`);
  }

  /** Inserta como postgres una fila fresca de `t` en la ONG y devuelve su id. */
  async parent(tenantId: string, t: string): Promise<string> {
    const row = await this.row(tenantId, t);
    await this.insertAsOwner(t, row);
    return String(row[this.info.pk[t]]);
  }

  async insertAsOwner(t: string, row: Record<string, unknown>) {
    const keys = Object.keys(row);
    await this.db.query(
      `insert into public.${t} (${keys.map((k) => `"${k}"`).join(",")}) select ${keys.map((k) => `r."${k}"`).join(",")} from jsonb_populate_record(null::public.${t}, $1) r`,
      [row],
    );
  }

  /** Borra filas por id sin disparar los triggers de inmutabilidad (limpieza de controles positivos). */
  async remove(t: string, ids: string[]) {
    if (!ids.length) return;
    await this.db.query("begin");
    try {
      await this.db.query("set local session_replication_role = replica");
      await this.db.query(`delete from public.${t} where ${this.info.pk[t]} = any($1)`, [ids]);
      await this.db.query("commit");
    } catch (e) {
      await this.db.query("rollback");
      throw e;
    }
  }

  private async authUserWithoutProfile(): Promise<string> {
    const env = localEnv();
    const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.auth.admin.createUser({ email: `iso-z-fresh-${hex()}@isolation.invalid`, password: "Iso-Test-Pass-2030!", email_confirm: true });
    if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
    const { rows } = await this.db.query("select 1 from public.profiles where id = $1", [data.user.id]);
    if (rows.length) throw new Error("se creó un perfil inesperado");
    return data.user.id;
  }
}
