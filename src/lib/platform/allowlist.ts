// Lista blanca de service_role (§6.3.3), verificada por allowlist.test.ts con el escáner de AST.
// Fuente: "Inventario de service_role" del plan de la Fase 3.
// - PLATFORM_DB_ALLOWLIST: archivos que pueden usar el cliente de plataforma para siempre. Solo entran los que
//   ya existen y lo usan (el test rompe ante entradas muertas); tenant/db.ts, tenant/storage.ts y
//   domains/service.ts se agregan en la tarea que los crea.
// - PENDING_MIGRATION: consumidores de ONG que todavía usan createAdminClient (filas 9–37). Cada tarea de
//   migración saca sus filas; la Task 18 la deja vacía y borra src/lib/supabase/admin.ts.

export const PLATFORM_DB_ALLOWLIST: readonly { file: string; reason: string }[] = [
  { file: "src/lib/platform/db.ts", reason: "fábrica del cliente de plataforma: único lugar que lee la clave de servicio" },
  { file: "src/lib/platform/auth.ts", reason: "platform_admins (superadmin)" },
  { file: "src/lib/tenant/db.ts", reason: "getTenantDb: plan B envuelve el cliente de plataforma con el filtro de ONG; plan A firma el JWT tenant_service con el secreto JWT. No exporta el cliente crudo" },
  { file: "src/lib/tenant/storage.ts", reason: "getTenantStorage: modo filter usa el cliente de plataforma con la ruta de la ONG validada; modo jwt usa el token tenant_service. No exporta el cliente crudo" },
  { file: "src/lib/tenant/lookup.ts", reason: "resolveHost: tenants, tenant_domains y tenant_slug_redirects antes de conocer la ONG" },
  { file: "src/lib/platform/tenants.ts", reason: "listActiveTenantIds: los crons por ONG listan las ONG activas (tenants) antes de operar cada una con getTenantDb" },
  { file: "src/lib/identity/login.ts", reason: "GoTrue + tenant_user_for_login" },
  { file: "src/lib/identity/throttle.ts", reason: "login_throttle_*" },
  { file: "src/lib/identity/reset.ts", reason: "password_resets y GoTrue" },
  { file: "src/lib/identity/users.ts", reason: "GoTrue y tenant_users" },
  { file: "scripts/create-platform-admin.ts", reason: "script de CLI: no puede importar server-only, lee la clave por su cuenta" },
];

export const PENDING_MIGRATION: readonly { file: string; task: number }[] = [
  // Tasks 16 y 17 (bandeja, bot, webhook y crons) migradas: sin pendientes de esas tareas.
];
