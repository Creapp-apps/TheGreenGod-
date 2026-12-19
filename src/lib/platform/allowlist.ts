// Lista blanca de service_role (§6.3.3), verificada por allowlist.test.ts con el escáner de AST.
// Fuente: "Inventario de service_role" del plan de la Fase 3.
// - PLATFORM_DB_ALLOWLIST: archivos que pueden usar el cliente de plataforma para siempre. Solo entran los que
//   ya existen y lo usan (el test rompe ante entradas muertas); tenant/db.ts, tenant/storage.ts y
//   domains/service.ts ya están.
// - PENDING_MIGRATION: vacía desde la Task 18 (src/lib/supabase/admin.ts borrado). Se mantiene el tipo para que el
//   test siga exigiendo que no haya entradas pendientes ni importaciones del módulo viejo.

export const PLATFORM_DB_ALLOWLIST: readonly { file: string; reason: string }[] = [
  { file: "src/lib/platform/db.ts", reason: "fábrica del cliente de plataforma: único lugar que lee la clave de servicio" },
  { file: "src/lib/platform/auth.ts", reason: "platform_admins (superadmin)" },
  { file: "src/lib/tenant/db.ts", reason: "getTenantDb: plan B envuelve el cliente de plataforma con el filtro de ONG; plan A firma el JWT tenant_service con el secreto JWT. No exporta el cliente crudo" },
  { file: "src/lib/tenant/storage.ts", reason: "getTenantStorage: modo filter usa el cliente de plataforma con la ruta de la ONG validada; modo jwt usa el token tenant_service. No exporta el cliente crudo" },
  { file: "src/lib/tenant/lookup.ts", reason: "resolveHost: tenants, tenant_domains y tenant_slug_redirects antes de conocer la ONG" },
  { file: "src/lib/domains/service.ts", reason: "tenant_domains es tabla de plataforma (getTenantDb no la ve) y set_primary_domain es RPC de service_role; cada operación recibe el tenantId de la sesión y filtra por él. No exporta el cliente crudo" },
  { file: "src/lib/integrations/service.ts", reason: "tenant_integrations es tabla de plataforma; cada operación filtra por el tenantId recibido; devuelve secretos descifrados solo a módulos de servidor; no exporta el cliente crudo" },
  { file: "src/lib/usage/usage.ts", reason: "tenant_usage_daily y tenant_limits son tablas de plataforma y usage_bump es RPC de service_role; cada operación recibe el tenantId ya resuelto por el servidor y no lo toma de input del usuario. Falla abierto. No exporta el cliente crudo" },
  { file: "src/lib/usage/quotas.ts", reason: "cupos de staff, socios y almacenamiento: tenant_limits es tabla de plataforma y quota_usage es RPC de service_role; recibe el tenantId ya resuelto por el servidor, nunca de input del usuario. Falla abierto. No exporta el cliente crudo" },
  { file: "src/lib/portal/store.ts", reason: "portal de ingreso: access_portal_config y access_entries son tablas de plataforma y claim_access es RPC de service_role; cada operación recibe el tenantId ya resuelto por el servidor (proxy firmado o sesión del panel), nunca de input del usuario. Los visitantes solo ven números de ingreso ocupados, jamás nombres; no exporta el cliente crudo" },
  { file: "src/lib/platform/tenants.ts", reason: "listActiveTenantIds: los crons por ONG listan las ONG activas (tenants) antes de operar cada una con getTenantDb; getTenantNameById: tenants.name para la marca por defecto (getBrandingForTenant); getTenantSiteBase: lee tenant_domains (dominio primario verificado) y tenants (slug, ONG activa) del tenantId de la fila procesada para armar el host de los enlaces del bot" },
  { file: "src/lib/platform/audit.ts", reason: "platform_audit_log es tabla de plataforma de solo agregado: recordAudit solo inserta; el meta rechaza emails, teléfonos y tokens; no exporta el cliente crudo" },
  { file: "src/lib/platform/alerts.ts", reason: "platform_alerts es tabla de plataforma: raiseAlert deduplica por dedupe_key, listAlerts y resolveAlert la leen y resuelven; no exporta el cliente crudo" },
  { file: "src/lib/platform/admin.ts", reason: "administración de ONG desde la plataforma: tenants, plans, tenant_limits, tenant_domains (lectura), set_tenant_status (RPC de service_role) y GoTrue Admin para bloquear usuarios; cada operación recibe el tenantId explícito y nunca opera _platform; no exporta el cliente crudo" },
  { file: "src/lib/platform/provision.ts", reason: "alta de ONG desde la plataforma: la ONG está en provisioning (getTenantDb no sirve), así que escribe tenants, tenant_branding, business_settings, tenant_counters, tenant_limits, tenant_domains, tenant_users y el perfil del primer Presidente con el tenantId recién creado, más GoTrue Admin y set_tenant_status; cada paso es idempotente; no exporta el cliente crudo" },
  { file: "src/lib/platform/storage-admin.ts", reason: "archivos de una ONG desde la plataforma (exportación y purga): getTenantStorage rechaza las ONG que no están activas; todo queda acotado a `<tenantId>/` con assertTenantPath y el bucket privado platform-exports; no exporta el cliente crudo" },
  { file: "src/lib/platform/export.ts", reason: "exportación de los datos de una ONG (ZIP con CSV por tabla y sus archivos): lee las tablas de la ONG indicada con el tenantId explícito, descarta columnas con secretos y hashes, exige la capacidad tenants:write y audita; no exporta el cliente crudo" },
  { file: "src/lib/cron/active-tenants.ts", reason: "cron de seguimiento diario: lista solo los ids de las ONG activas (tenants es tabla de plataforma, getTenantDb no la ve); no lee ni devuelve datos de negocio, nombres ni secretos, excluye _platform; cada ONG se procesa después aislada con su getTenantDb; no exporta el cliente crudo" },
  { file: "src/lib/platform/purge.ts", reason: "purga de una ONG cancelada y vencida: tenants, tenant_domains, tenant_integrations y purge_tenant_rows (RPC de service_role) con el tenantId explícito; se niega si la ONG no está cancelada con el plazo vencido y nunca opera _platform; no exporta el cliente crudo" },
  { file: "src/lib/platform/inactive-brand.ts", reason: "marca de una ONG suspendida o cancelada para la página de servicio no disponible: getTenantDb rechaza las ONG inactivas, así que lee tenants (nombre y estado) y la fila de tenant_branding del tenantId firmado por el proxy (solo marca pública, nada de negocio); devuelve null si la ONG no está suspendida/cancelada; no exporta el cliente crudo" },
  { file: "src/lib/platform/support.ts", reason: "soporte de solo lectura con acceso temporal: support_access_settings y support_access_grants son tablas de plataforma sin acceso para la ONG; cada operación recibe el tenantId explícito (de la sesión de la ONG o del panel), el diagnóstico exige un acceso vigente de esa ONG y solo cuenta filas (nunca devuelve registros de negocio); no exporta el cliente crudo" },
  { file: "src/lib/platform/orphans.ts", reason: "huérfanos de Auth: GoTrue Admin (listUsers) y consulta de tenant_users y platform_admins por id, solo para CONTAR usuarios sin ONG ni rol de plataforma (más viejos de 1 h); no borra nada, no devuelve emails y no exporta el cliente crudo" },
  { file: "src/lib/identity/login.ts", reason: "GoTrue + tenant_user_for_login (RPC de service_role) + platform_admins; antes de conocer la sesión de la ONG" },
  { file: "src/lib/identity/throttle.ts", reason: "login_throttle_hit/locked_until y limpieza de login_throttle (tabla y RPC solo de service_role)" },
  { file: "src/lib/identity/reset.ts", reason: "password_resets, tenant_users, platform_admins y GoTrue Admin; profiles va por getTenantDb" },
  { file: "src/lib/identity/users.ts", reason: "GoTrue Admin (alta, baja, ban, contraseña), tenant_users y password_resets; profiles va por getTenantDb" },
  { file: "scripts/migrate-tgg-integration.ts", reason: "script de CLI del cutover de la F5: pasa las credenciales de Meta de TGG a tenant_integrations (cifradas) con saveIntegration; simulacro por defecto, --yes solo local, --yes-hosted exige --i-have-a-backup; nunca imprime un secreto completo" },
  { file: "scripts/rotate-integrations-kek.ts", reason: "script de CLI: re-cifra tenant_integrations con la KEK actual (cliente de servicio propio); simulacro por defecto, --yes solo local, --yes-hosted exige --i-have-a-backup; solo imprime conteos" },
  { file: "scripts/loadtest-ong.ts", reason: "script de CLI de la prueba de carga (F7): siembra y borra ONG de prueba con la clave de servicio; solo local por defecto, hospedado exige --yes-hosted y --target-host con el host exacto; nunca imprime credenciales" },
  { file: "scripts/backfill-pedidos-caja.ts", reason: "script de CLI del módulo contable: carga en la caja los pedidos ya cobrados antes del módulo; simulacro por defecto, --apply exige --confirm-host con el host exacto; solo imprime conteos" },
  { file: "scripts/create-platform-admin.ts", reason: "script de CLI: no puede importar server-only, lee la clave por su cuenta" },
];

export const PENDING_MIGRATION: readonly { file: string; task: number }[] = [];

/**
 * RPC que siguen por el cliente de sesión (`@/lib/supabase/server`) en los módulos que pasaron a getTenantDb en la
 * migración 0043 (Fase 4, Task 1). Clave = archivo. Esas funciones chequean el rol con current_app_role() /
 * can_finance() y escriben created_by = auth.uid(): necesitan el usuario de la sesión, y tenant_service no tiene
 * usuario. En esos archivos el cliente de sesión SOLO puede llamar a estas RPC (ni `.from`, ni `.auth`, ni pasarlo a
 * otra función): lo verifica src/lib/tenant/session-client-scan.test.ts. Un archivo de la lista de módulos migrados
 * que no está acá no puede usar el cliente de sesión para nada.
 */
export const SESSION_RPC_EXCEPTIONS: Readonly<Record<string, { rpcs: readonly string[]; reason: string }>> = {
  "src/app/admin/expedientes/actions.ts": {
    rpcs: ["create_case", "advance_case", "requeue_reminders"],
    reason: "chequean el rol con current_app_role() (auth.uid()) y advance_case marca app.advance_case para el trigger del médico; tenant_service no tiene usuario",
  },
  "src/app/admin/finanzas/actions.ts": {
    rpcs: ["finance_transfer", "finance_register_member_payment", "finance_account_balances"],
    reason: "chequean can_finance() y escriben created_by = auth.uid() en los movimientos; tenant_service no tiene usuario. finance_account_balances() (0050) suma saldos en SQL con la RLS de la sesión y getTenantDb no expone rpc",
  },
};
