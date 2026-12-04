// Lista blanca de service_role (§6.3.3), verificada por allowlist.test.ts con el escáner de AST.
// Fuente: "Inventario de service_role" del plan de la Fase 3.
// - PLATFORM_DB_ALLOWLIST: archivos que pueden usar el cliente de plataforma para siempre. Solo entran los que
//   ya existen y lo usan (el test rompe ante entradas muertas); tenants.ts, tenant/db.ts, tenant/storage.ts y
//   domains/service.ts se agregan en la tarea que los crea.
// - PENDING_MIGRATION: consumidores de ONG que todavía usan createAdminClient (filas 9–37). Cada tarea de
//   migración saca sus filas; la Task 18 la deja vacía y borra src/lib/supabase/admin.ts.

export const PLATFORM_DB_ALLOWLIST: readonly { file: string; reason: string }[] = [
  { file: "src/lib/platform/db.ts", reason: "fábrica del cliente de plataforma: único lugar que lee la clave de servicio" },
  { file: "src/lib/platform/auth.ts", reason: "platform_admins (superadmin)" },
  { file: "src/lib/tenant/db.ts", reason: "getTenantDb: plan B envuelve el cliente de plataforma con el filtro de ONG; plan A firma el JWT tenant_service con el secreto JWT. No exporta el cliente crudo" },
  { file: "src/lib/tenant/storage.ts", reason: "getTenantStorage: modo filter usa el cliente de plataforma con la ruta de la ONG validada; modo jwt usa el token tenant_service. No exporta el cliente crudo" },
  { file: "src/lib/tenant/lookup.ts", reason: "resolveHost: tenants, tenant_domains y tenant_slug_redirects antes de conocer la ONG" },
  { file: "src/lib/identity/login.ts", reason: "GoTrue + tenant_user_for_login" },
  { file: "src/lib/identity/throttle.ts", reason: "login_throttle_*" },
  { file: "src/lib/identity/reset.ts", reason: "password_resets y GoTrue" },
  { file: "src/lib/identity/users.ts", reason: "GoTrue y tenant_users" },
  { file: "scripts/create-platform-admin.ts", reason: "script de CLI: no puede importar server-only, lee la clave por su cuenta" },
];

export const PENDING_MIGRATION: readonly { file: string; task: number }[] = [
  // Task 11 — sitio público, lecturas
  { file: "src/lib/catalogo/public.ts", task: 11 },
  { file: "src/lib/site-copy/public.ts", task: 11 },
  { file: "src/lib/landing/public-media.ts", task: 11 },
  { file: "src/lib/org/public-contact.ts", task: 11 },
  // Task 12 — sitio público, acciones
  { file: "src/lib/publico/rate-limit.ts", task: 12 },
  { file: "src/lib/turnos/public-booking.ts", task: 12 },
  { file: "src/app/(public)/actions.ts", task: 12 },
  { file: "src/app/(public)/asociarme/firmar/[token]/actions.ts", task: 12 },
  // Task 13 — panel, Ajustes
  { file: "src/app/admin/ajustes/roles/actions.ts", task: 13 },
  { file: "src/app/admin/ajustes/actions.ts", task: 13 },
  { file: "src/app/admin/ajustes/textos/actions.ts", task: 13 },
  { file: "src/app/admin/ajustes/imagenes/actions.ts", task: 13 },
  { file: "src/app/admin/ajustes/documentos/actions.ts", task: 13 },
  // Task 14 — panel, Catálogo y Médicos
  { file: "src/app/admin/catalogo/actions.ts", task: 14 },
  { file: "src/app/admin/medicos/actions.ts", task: 14 },
  // Task 15 — panel, Socios, Leads, Turnos, Insumos y ticket
  { file: "src/app/admin/socios/actions.ts", task: 15 },
  { file: "src/app/admin/leads-lista/actions.ts", task: 15 },
  { file: "src/app/admin/turnos/actions.ts", task: 15 },
  { file: "src/app/admin/finanzas/insumos/actions.ts", task: 15 },
  { file: "src/app/admin/dispensario/[id]/ticket/route.ts", task: 15 },
  // Task 16 — bandeja, bot y webhook
  { file: "src/app/admin/actions.ts", task: 16 },
  { file: "src/app/admin/conversation-actions.ts", task: 16 },
  { file: "src/lib/meta/inbox.ts", task: 16 },
  { file: "src/lib/bot/runner.ts", task: 16 },
  { file: "src/lib/bot/redaccion.ts", task: 16 },
  { file: "src/lib/meta/receive.ts", task: 16 },
  // Task 17 — crons
  { file: "src/lib/meta/instagram-poll.ts", task: 17 },
  { file: "src/app/api/cron/inactividad/route.ts", task: 17 },
  { file: "src/app/api/cron/limpiar-borradores/route.ts", task: 17 },
];
