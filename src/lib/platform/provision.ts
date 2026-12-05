import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { buildAlias, isAlias } from "@/lib/identity/alias";
import { normalizeEmail } from "@/lib/identity/email";
import { createToken, linkBaseFor, voidPendingTokens } from "@/lib/identity/reset";
import { getMailer } from "@/lib/mail/mailer";
import { inviteEmail } from "@/lib/mail/templates";
import { BASE_PALETTE } from "@/lib/brand/defaults";
import { createPlatformClient } from "@/lib/platform/db";
import type { PlatformRole } from "@/lib/platform/auth";
import { hostConfigFromEnv } from "@/lib/tenant/host";
import { isValidSlug, RESERVED_SLUGS } from "@/lib/tenant/slugs";
import { recordAudit } from "./audit";
import { can } from "./capability-table";
import { invalidateTenantCaches } from "./invalidate";
import { NEUTRAL_BUSINESS_SETTINGS, NEUTRAL_KEYS } from "./neutral-defaults";

// Alta de una ONG desde la plataforma (Fase 6). Cada paso es idempotente: `provisionTenant` con el mismo slug y el
// mismo email del Presidente reanuda desde el primer paso incompleto, sin duplicar filas ni usuarios. La ONG queda en
// `provisioning` (no resuelve por host ni opera) hasta el último paso. Todo va por el cliente de plataforma: mientras
// la ONG no está `active`, getTenantDb no sirve. Nada de lo que se loguea o audita lleva el email, el enlace ni el motivo.

export type ProvisionInput = {
  slug: string;
  name: string;
  legalName?: string;
  cuit?: string;
  presidentEmail: string;
  presidentName: string;
  planId?: string;
};
export type ProvisionResult = {
  tenantId: string;
  status: "active" | "provisioning";
  /** El enlace de invitación, una sola vez, solo si el mail no salió (sin RESEND_API_KEY o con error). Nunca se loguea. */
  inviteLink: string | null;
  steps: Array<{ step: string; ok: boolean }>;
};

/** Error de validación del alta, con un mensaje listo para mostrar (es-AR). No se creó nada. */
export class ProvisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProvisionError";
  }
}

const DEFAULT_PLAN = "Piloto";
const SLUG_HOLD_MS = 365 * 24 * 3600_000; // mismo plazo que tenants_slug_change (12 meses)
const UNIQUE_VIOLATION = "23505";
const MAX_NAME = 80; // tenant_branding.display_name

type Db = ReturnType<typeof createPlatformClient>;
type StepFail = Error & { code?: string };

/** Marca del pedido de alta (quién la pidió), para reanudar solo con el mismo Presidente. Es un hash, no el email. */
const markerOf = (slug: string, email: string) => `alta:${createHash("sha256").update(`${slug}\0${email}`).digest("hex").slice(0, 32)}`;

function fail(message: string, code?: string): never {
  const e: StepFail = new Error(message);
  e.code = code;
  throw e;
}
const must = (r: { error: { code?: string; message: string } | null }, what: string) => {
  if (r.error) fail(what, r.error.code);
};

function validate(input: ProvisionInput): { slug: string; name: string; email: string; presidentName: string } {
  const slug = input.slug.trim();
  if (RESERVED_SLUGS.includes(slug)) throw new ProvisionError("Esa dirección (slug) está reservada: elegí otra.");
  if (!isValidSlug(slug)) {
    throw new ProvisionError("La dirección (slug) no es válida: usá de 3 a 40 letras minúsculas, números o guiones, sin guiones dobles.");
  }
  const name = input.name.trim();
  if (!name || name.length > MAX_NAME) throw new ProvisionError(`El nombre es obligatorio y tiene hasta ${MAX_NAME} caracteres.`);
  const email = normalizeEmail(input.presidentEmail);
  if (!email || isAlias(email) || email.endsWith(".invalid")) throw new ProvisionError("El email del Presidente no es válido.");
  const presidentName = input.presidentName.trim();
  if (!presidentName) throw new ProvisionError("El nombre del Presidente es obligatorio.");
  return { slug, name, email, presidentName };
}

type TenantRow = { id: string; status: string; status_reason: string | null };

async function findBySlug(db: Db, slug: string): Promise<TenantRow | null> {
  const { data, error } = await db.from("tenants").select("id, status, status_reason").eq("slug", slug).maybeSingle();
  if (error) throw new ProvisionError("No se pudo consultar la ONG. Probá de nuevo.");
  return (data as TenantRow | null) ?? null;
}

/** Pasos 1 y 2: decide si se crea, se reanuda o se rechaza. Devuelve la fila de la ONG y si ya estaba activa. */
async function claimTenant(db: Db, v: { slug: string; name: string; email: string }, input: ProvisionInput, marker: string): Promise<{ id: string; active: boolean }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await findBySlug(db, v.slug);
    if (existing) {
      if (existing.status_reason !== marker) {
        throw new ProvisionError(
          existing.status === "provisioning"
            ? "Esa ONG está en alta con otro Presidente. Reanudá con el mismo email o elegí otra dirección."
            : "Esa dirección (slug) ya está en uso.",
        );
      }
      if (existing.status === "active") return { id: existing.id, active: true };
      if (existing.status === "provisioning") return { id: existing.id, active: false };
      throw new ProvisionError("Esa dirección (slug) ya está en uso.");
    }
    const held = await db
      .from("tenant_slug_redirects")
      .select("tenant_id")
      .eq("old_slug", v.slug)
      .gt("created_at", new Date(Date.now() - SLUG_HOLD_MS).toISOString());
    if (held.error) throw new ProvisionError("No se pudo consultar la ONG. Probá de nuevo.");
    if ((held.data ?? []).length > 0) throw new ProvisionError("Esa dirección (slug) la dejó otra ONG hace poco y sigue reservada: elegí otra.");

    const id = randomUUID();
    const ins = await db.from("tenants").insert({
      id,
      slug: v.slug,
      name: v.name,
      legal_name: input.legalName?.trim() || null,
      cuit: input.cuit?.trim() || null,
      status: "provisioning",
      status_reason: marker,
    });
    if (!ins.error) return { id, active: false };
    if (ins.error.code === UNIQUE_VIOLATION) continue; // otra alta con el mismo slug en paralelo: se relee
    if (ins.error.code === "23514") throw new ProvisionError("Esa dirección (slug) la dejó otra ONG hace poco y sigue reservada: elegí otra.");
    throw new ProvisionError("No se pudo crear la ONG. Probá de nuevo.");
  }
  throw new ProvisionError("Esa dirección (slug) ya está en uso.");
}

const colorColumn = (k: string) => `color_${k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)}`;

type ResolvedPlan = {
  id: string;
  messages_month: number | null;
  nlu_month: number | null;
  hard_block: boolean;
  staff_max: number | null;
  members_max: number | null;
  storage_mb: number | null;
};

async function resolvePlan(db: Db, planId: string | undefined): Promise<ResolvedPlan> {
  const q = db.from("plans").select("id, messages_month, nlu_month, hard_block, staff_max, members_max, storage_mb").eq("active", true);
  const { data, error } = await (planId ? q.eq("id", planId) : q.eq("name", DEFAULT_PLAN)).maybeSingle();
  if (error || !data) fail("plan", error?.code);
  return data as ResolvedPlan;
}

/** uuid v4 estable derivado de (ONG, email): mismo alta, mismo usuario de Auth. No es un secreto (el login pide contraseña). */
function presidentAuthId(tenantId: string, email: string): string {
  const h = createHash("sha256").update(`president\0${tenantId}\0${email}`).digest("hex");
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Alias del usuario de Auth ya creado para este alta, "ajeno" si existe pero no es de esta ONG, o null si no existe. */
async function reusableAuthUser(db: Db, id: string, tenantId: string): Promise<string | "ajeno" | null> {
  const got = await db.auth.admin.getUserById(id);
  const user = got.data?.user;
  if (got.error || !user) return null;
  const meta = (user.app_metadata ?? {}) as { tenant_id?: string };
  if (meta.tenant_id !== tenantId || !user.email || !isAlias(user.email)) return "ajeno";
  return user.email;
}

/** Paso 8. Devuelve el enlace de invitación a mostrar (null si salió por mail o si la invitación ya se usó). */
async function ensurePresident(db: Db, tenantId: string, slug: string, name: string, email: string, presidentName: string): Promise<string | null> {
  const found = await db.from("tenant_users").select("auth_user_id").eq("tenant_id", tenantId).eq("login_email", email).maybeSingle();
  must(found, "tenant_users");
  let userId = (found.data as { auth_user_id: string } | null)?.auth_user_id ?? null;

  if (!userId) {
    // Id DETERMINISTA por (ONG, email): si un intento anterior creó el usuario de Auth y se cortó antes de la fila de
    // tenant_users, el reintento lo encuentra y lo reutiliza (con su alias) en vez de crear otro y dejar un huérfano.
    const wantedId = presidentAuthId(tenantId, email);
    let alias: string | null = null;
    const reuse = await reusableAuthUser(db, wantedId, tenantId);
    if (reuse === "ajeno") fail("auth", "usuario_ajeno");
    if (reuse) alias = reuse;
    if (!alias) {
      const fresh = buildAlias(tenantId, randomUUID());
      const created = await db.auth.admin.createUser({
        id: wantedId,
        email: fresh,
        password: randomBytes(32).toString("base64url"), // nadie la conoce: la persona elige la suya con el enlace
        email_confirm: true,
        user_metadata: { full_name: presidentName },
        app_metadata: { tenant_id: tenantId },
      });
      if (created.error || !created.data?.user) {
        // carrera con otro intento del mismo alta: si ya existe, se usa
        const again = await reusableAuthUser(db, wantedId, tenantId);
        if (!again || again === "ajeno") fail("auth");
        alias = again;
      } else alias = fresh;
    }
    userId = wantedId;
    const tu = await db.from("tenant_users").insert({ auth_user_id: userId, tenant_id: tenantId, login_email: email, alias_email: alias });
    if (tu.error) {
      // sin la fila de tenant_users el usuario de Auth quedaría huérfano: se intenta deshacer; si no se puede, el reintento lo reutiliza
      await db.auth.admin.deleteUser(userId).catch(() => {});
      fail("tenant_users", tu.error.code);
    }
  }

  // El trigger de Auth crea el perfil como 'paciente'; acá se fija el rol real. Update (no upsert): sin perfil, falla.
  const prof = await db.from("profiles").update({ role: "presidente", full_name: presidentName, active: true }).eq("id", userId).eq("tenant_id", tenantId).select("id");
  must(prof, "profiles");
  if (!prof.data || prof.data.length === 0) fail("profiles", "sin_perfil");

  const used = await db.from("password_resets").select("id").eq("tenant_id", tenantId).eq("auth_user_id", userId).eq("kind", "invite").not("used_at", "is", null).limit(1);
  must(used, "password_resets");
  if ((used.data ?? []).length > 0) return null; // ya aceptó la invitación: no hay enlace nuevo

  // Base EXPLÍCITA de la ONG (no la del request, que es el host de plataforma): https://<slug>.<MIONG_ROOT_DOMAIN>
  const base = linkBaseFor({ host: `${slug}.${hostConfigFromEnv().rootDomain}` });
  await voidPendingTokens(db, tenantId, userId);
  const token = await createToken(db, tenantId, userId, "invite", base);
  if (!token) fail("invitacion");

  if (process.env.RESEND_API_KEY) {
    try {
      const mail = inviteEmail({ orgName: name, link: token.link, expiresHours: 24 });
      if ((await getMailer().send({ to: email, fromName: name, ...mail })).ok) return null;
    } catch {
      // cae al enlace en pantalla
    }
  }
  return token.link;
}

export async function provisionTenant(actor: { id: string; role: PlatformRole }, input: ProvisionInput): Promise<ProvisionResult> {
  if (!can(actor.role, "tenants:write")) throw new Error("forbidden");
  const v = validate(input);
  let rootDomain: string;
  try {
    rootDomain = hostConfigFromEnv().rootDomain;
  } catch {
    throw new ProvisionError("La plataforma no tiene configurado el dominio raíz (MIONG_ROOT_DOMAIN).");
  }
  const db = createPlatformClient();
  const marker = markerOf(v.slug, v.email);
  const claim = await claimTenant(db, v, input, marker);
  const tenantId = claim.id;
  const steps: ProvisionResult["steps"] = [{ step: "validate", ok: true }, { step: "tenant", ok: true }];
  if (claim.active) return { tenantId, status: "active", inviteLink: null, steps: [...steps, { step: "activate", ok: true }] };

  let inviteLink: string | null = null;
  const neutral = NEUTRAL_BUSINESS_SETTINGS(v.name, { legalName: input.legalName, cuit: input.cuit });
  const now = () => new Date().toISOString();

  const plan: Array<[string, () => Promise<void>]> = [
    [
      "branding",
      async () => {
        const colors = Object.fromEntries(Object.entries(BASE_PALETTE).map(([k, hex]) => [colorColumn(k), hex.toLowerCase()]));
        must(await db.from("tenant_branding").upsert({ tenant_id: tenantId, display_name: v.name, ...colors }, { onConflict: "tenant_id", ignoreDuplicates: true }), "tenant_branding");
      },
    ],
    [
      "settings",
      async () => {
        for (const key of NEUTRAL_KEYS) {
          // ignoreDuplicates: un reintento no pisa lo que la ONG ya editó
          must(await db.from("business_settings").upsert({ tenant_id: tenantId, key, value: neutral[key] as never }, { onConflict: "tenant_id,key", ignoreDuplicates: true }), "business_settings");
        }
      },
    ],
    [
      "counters",
      async () => {
        must(await db.from("tenant_counters").upsert({ tenant_id: tenantId, key: "ticket", value: 0 }, { onConflict: "tenant_id,key", ignoreDuplicates: true }), "tenant_counters");
      },
    ],
    [
      "limits",
      async () => {
        const p = await resolvePlan(db, input.planId);
        must(await db.from("tenants").update({ plan_id: p.id }).eq("id", tenantId), "tenants");
        must(
          await db
            .from("tenant_limits")
            .upsert(
              {
                tenant_id: tenantId,
                messages_month: p.messages_month,
                nlu_month: p.nlu_month,
                hard_block: p.hard_block,
                staff_max: p.staff_max,
                members_max: p.members_max,
                storage_mb: p.storage_mb,
              },
              { onConflict: "tenant_id", ignoreDuplicates: true },
            ),
          "tenant_limits",
        );
      },
    ],
    [
      "domain",
      async () => {
        const hostname = `${v.slug}.${rootDomain}`;
        must(
          await db
            .from("tenant_domains")
            .upsert({ tenant_id: tenantId, hostname, kind: "platform", status: "verified", verified_at: now(), is_primary: true }, { onConflict: "hostname", ignoreDuplicates: true }),
          "tenant_domains",
        );
        const own = await db.from("tenant_domains").select("tenant_id").eq("hostname", hostname).maybeSingle();
        must(own, "tenant_domains");
        if ((own.data as { tenant_id: string } | null)?.tenant_id !== tenantId) fail("tenant_domains", "hostname_ajeno");
      },
    ],
    [
      "president",
      async () => {
        inviteLink = await ensurePresident(db, tenantId, v.slug, v.name, v.email, v.presidentName);
      },
    ],
    [
      "activate",
      async () => {
        // el motivo conserva la marca del pedido: así repetir un alta ya completa es idempotente
        must(await db.rpc("set_tenant_status", { p_tenant: tenantId, p_to: "active", p_reason: marker, p_retention_days: 90 }), "set_tenant_status");
      },
    ],
  ];

  for (const [step, run] of plan) {
    try {
      await run();
      steps.push({ step, ok: true });
    } catch (e) {
      steps.push({ step, ok: false });
      // sin el email, el enlace ni el motivo: solo el paso y el código de la base
      const code = (e as StepFail).code;
      console.error("[provision] falló un paso del alta", { tenant_id: tenantId, step, code: code ?? null });
      await recordAudit({ actor, tenantId, action: "tenant.provision.failed", meta: { step, ...(code ? { code } : {}) } }).catch(() => {});
      return { tenantId, status: "provisioning", inviteLink: null, steps };
    }
  }
  // un host negativo cacheado durante el alta (o un "no activa") no tiene que sobrevivir a la activación en este proceso
  invalidateTenantCaches(tenantId);
  await recordAudit({ actor, tenantId, action: "tenant.provision.completed", meta: { steps: steps.length } }).catch(() => {});
  return { tenantId, status: "active", inviteLink, steps };
}
