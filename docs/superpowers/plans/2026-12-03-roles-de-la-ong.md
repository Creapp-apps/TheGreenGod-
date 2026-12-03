# Roles de la ONG — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cinco roles (Presidente, Administración, Tesorería, Médico, Paciente) con permisos por módulo, asignados por el Presidente desde Ajustes → "Roles de la ONG", con el Médico usando su propia agenda, horarios y pacientes.

**Architecture:** Una matriz de permisos pura (`permissions.ts`) que consultan páginas, acciones y menú; `requirePermission` reemplaza a `requireRole`. La migración va en dos tiempos: `0024` (columnas, roles, funciones; el código tolera roles viejos y nuevos) y `0025` (RLS reforzada), que el usuario aplica a mano cuando se le avise.

**Tech Stack:** Next.js (versión con cambios: leer `node_modules/next/dist/docs/`), Supabase (Auth admin API con service_role, RLS), React, Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-roles-de-la-ong-design.md`

## Global Constraints

- Roles en base y código: `presidente`, `administracion`, `tesoreria`, `medico`, `paciente`. Un rol único por usuario.
- Compatibilidad: hasta que se aplique `0024`, la base tiene `admin`/`agente`. `normalizeRole` mapea `admin→presidente`, `agente→administracion`; el código funciona antes y después de la migración.
- Matriz de permisos (la aprobada): ver spec. Tesorería NO ve datos de salud; Administración NO ve Finanzas.
- El Presidente nunca puede quedar sin acceso: no cambia su propio rol, no se desactiva, y no se puede dejar al sistema sin un Presidente activo (validado en servidor y por trigger en la base).
- Un usuario `paciente` o `active = false` no accede al panel ni lee datos por la API.
- Las migraciones SQL no se prueban contra la base real desde esta sesión: se escriben y revisan con cuidado; el usuario las aplica con respaldo previo. No aplicar `0025` hasta que el usuario confirme que `0024` y el código funcionan.
- Sin dependencias nuevas. Copy es-AR con voseo.
- Todo `requireRole`/`hasRole` desaparece al terminar el refactor (`grep -rn "requireRole\|hasRole(" src` sin resultados fuera de tests migrados).

## Review Focus

- Cuenta con rol legado (`admin`/`agente`) antes de correr `0024` → sigue entrando con el permiso equivalente (Task 1).
- Usuario sin perfil, `paciente` o desactivado → `/acceso-denegado`, no un error ni acceso parcial (Task 2).
- Médico sin ficha vinculada (`doctor_id` nulo) → no ve ningún turno ni paciente, en vez de verlos todos (Task 5).
- Médico pidiendo por URL o acción el turno/expediente de otro médico → denegado (Task 5).
- Último Presidente intentando bajarse el rol, desactivarse o ser desactivado por otra pestaña → rechazado (Task 4).
- Invitar un email que ya existe, o vincular una ficha de médico que ya tiene cuenta → error claro, sin duplicar (Task 4).
- Tesorería abriendo por URL una pantalla clínica, o Administración Finanzas → `/acceso-denegado` (Task 3).

---

### Task 1: Matriz de permisos (módulo puro)

**Files:**
- Create: `src/lib/auth/permissions.ts`
- Test: `src/lib/auth/permissions.test.ts`

**Interfaces:**
- Produces:
  - `ROLES = ["presidente","administracion","tesoreria","medico","paciente"] as const`; `type Role`
  - `type Permission` = `"bandeja" | "socios.todos" | "socios.propios" | "socios.editar" | "turnos.todos" | "turnos.propios" | "horarios.todos" | "horarios.propios" | "expedientes.todos" | "expedientes.propios" | "dispensario" | "catalogo" | "finanzas" | "eliminar" | "medicos.ver" | "medicos.gestionar" | "ajustes" | "roles"`
  - `PERMISSIONS: Record<Permission, readonly Role[]>`
  - `normalizeRole(raw: string | null | undefined): Role | null` (`admin→presidente`, `agente→administracion`, los cinco válidos tal cual, cualquier otro → `null`)
  - `can(role: Role | null | undefined, p: Permission): boolean` y `canAny(role, ps: Permission[]): boolean`
  - `ROLE_LABEL: Record<Role, string>` ("Presidente", "Administración", "Tesorería", "Médico", "Paciente")
  - `ROLE_HOME: Record<Role, string>` (ruta de aterrizaje: presidente/administracion `"/admin"`, tesoreria `"/admin/finanzas"`, medico `"/admin/turnos"`, paciente `"/acceso-denegado"`)

- [ ] **Step 1: Write the failing tests:**
  - Tabla completa: para cada permiso, `PERMISSIONS[p]` coincide con la matriz del spec (p. ej. `finanzas` → `["presidente","tesoreria"]`; `bandeja` → `["presidente","administracion"]`; `eliminar` → `["presidente"]`; `socios.propios` → `["medico"]`; `socios.todos` → presidente, administración, tesorería).
  - `can("tesoreria","expedientes.todos")` → `false`; `can("administracion","finanzas")` → `false`; `can("medico","turnos.todos")` → `false`, `can("medico","turnos.propios")` → `true`.
  - `can(null, "bandeja")` y `can("paciente", cualquier permiso)` → `false`.
  - `normalizeRole("admin")` → `"presidente"`; `"agente"` → `"administracion"`; `"medico"` → `"medico"`; `"root"`, `""`, `null` → `null`.
- [ ] **Step 2: Run** `npx vitest run src/lib/auth/permissions.test.ts` — Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement** el módulo con las firmas de Interfaces.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/auth/permissions.ts src/lib/auth/permissions.test.ts docs/superpowers
git commit -m "feat(roles): matriz de permisos por rol"
```

---

### Task 2: Perfil con rol nuevo, `requirePermission` y migración `0024`

**Files:**
- Modify: `src/lib/auth/roles.ts`
- Create: `supabase/migrations/0024_roles.sql`
- Test: `src/lib/auth/roles.test.ts`

**Interfaces:**
- Consumes: `normalizeRole`, `can`, `canAny`, `Permission`, `Role` (Task 1).
- Produces (en `roles.ts`; `requireRole` y `hasRole` se mantienen como envoltorios temporales hasta Task 3):
  - `Profile = { id: string; role: Role; full_name: string | null; doctor_id: string | null; active: boolean }`
  - `getSessionProfile(): Promise<Profile | null>` (normaliza el rol; `null` si no hay perfil o el rol es desconocido)
  - `canProfile(profile: Profile | null, p: Permission): boolean` (falso si `!profile.active`)
  - `requirePermission(p: Permission): Promise<Profile>` y `requireAnyPermission(...ps: Permission[]): Promise<Profile>` (sin permiso o inactivo → `redirect("/acceso-denegado")`)
  - `requireStaff(): Promise<Profile>` (cualquier rol salvo `paciente`, activo)

- [ ] **Step 1: Write the failing tests** (`roles.test.ts`, mockeando `@/lib/supabase/server` y `next/navigation`): perfil `{role:"admin"}` (legado) → `getSessionProfile().role === "presidente"`; perfil `{role:"paciente"}` → `requireStaff()` redirige a `/acceso-denegado`; `{role:"tesoreria", active:true}` → `requirePermission("finanzas")` resuelve y `requirePermission("expedientes.todos")` redirige; `{role:"presidente", active:false}` → cualquier `requirePermission` redirige; sin fila de perfil → redirige.
- [ ] **Step 2: Run** `npx vitest run src/lib/auth/roles.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** los cambios en `roles.ts`. La consulta de perfil pide `id, role, full_name, doctor_id, active`; si `doctor_id`/`active` aún no existen (migración sin aplicar) la consulta devuelve error: caer a una segunda consulta de `id, role, full_name` con `doctor_id: null` y `active: true` para no romper el login antes de correr `0024`.
- [ ] **Step 4: Write `supabase/migrations/0024_roles.sql`** (todo en una transacción, idempotente donde se pueda), con estos pasos en orden:
  1. `alter table profiles drop constraint` del check de `role`; backfill `update profiles set role = 'presidente' where role = 'admin'` y `'administracion' where role = 'agente'`; nuevo `check (role in ('presidente','administracion','tesoreria','medico','paciente'))`; `alter column role set default 'paciente'`.
  2. `alter table profiles add column doctor_id uuid unique references doctors(id) on delete set null`, `add column active boolean not null default true`, y `check (doctor_id is null or role = 'medico')`.
  3. Funciones `security definer`, `stable`, `set search_path = public`, con `revoke ... from public` y `grant execute ... to authenticated`: `current_app_role()`, `is_staff()` (rol distinto de `paciente`, `active`), `is_admin()` redefinida como "Presidente activo", `can_finance()` (presidente o tesorería, activo), `can_clinical()` (presidente, administración o médico, activo), `my_doctor_id()`.
  4. Trigger `before update or delete on profiles` que impide dejar cero Presidentes activos (`raise exception 'ultimo_presidente'`).
  5. `handle_new_user` crea el perfil con rol `paciente`.
  6. Comentario final con el SQL manual para verificar: `select role, count(*) from profiles group by role;`.
- [ ] **Step 5: Run** `npx vitest run` completo y `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 6: Commit**
```bash
git add src/lib/auth supabase/migrations/0024_roles.sql
git commit -m "feat(roles): perfil con rol nuevo, requirePermission y migración 0024"
```
- [ ] **Step 7 (aviso al usuario):** pedirle que haga un respaldo y aplique `0024_roles.sql` en el SQL Editor de Supabase; verificar con la consulta del comentario final que no quedan `admin`/`agente` y que hay al menos un `presidente`. Seguir con Task 3 una vez confirmado.

---

### Task 3: Refactor a permisos, menú por rol y aterrizaje

**Files:**
- Modify: todos los archivos que llaman `requireRole`/`hasRole` (ver `grep -rn "requireRole(\|hasRole(" src`), `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/api/admin/badges/route.ts`, `src/app/login/*` (destino tras el login), y los tests que mockean `@/lib/auth/roles`.
- Modify: `src/lib/auth/roles.ts` (eliminar `requireRole` y `hasRole` al final)

**Interfaces:**
- Consumes: `requirePermission`, `requireAnyPermission`, `requireStaff`, `canProfile`, `ROLE_HOME` (Tasks 1 y 2).
- Mapeo obligatorio (viejo → nuevo):
  - `requireRole("agente")` en bandeja/leads/inbox/asignación/declaración → `requirePermission("bandeja")`; en catálogo → `"catalogo"`; en dispensario → `"dispensario"`.
  - `requireRole("admin")` en borrados (conversación, lead, turno, socio, catálogo) → `"eliminar"`; en finanzas (layout y acciones) → `"finanzas"`; en ajustes (layout, textos, imágenes, documentos) → `"ajustes"`.
  - `getLinkCodes` y las acciones de turnos hoy sin chequeo de rol → `requireAnyPermission("turnos.todos","turnos.propios")`.
  - Acciones de socios: `createMember`, `updateMember`, `setMemberStatus`, conversión de lead → `"socios.editar"`; `listMembers`/`getMember` → `requireAnyPermission("socios.todos","socios.propios")`.
  - Médicos: listar → `"medicos.ver"`; crear/editar/borrar/horarios → `"medicos.gestionar"` (los horarios del propio médico se abren en Task 5).
  - `isAdmin` de la UI (`turnos/page`, `catalogo/page`, `inbox-view`, `admin/page`) → `canProfile(profile, "eliminar")` o el permiso específico que gobierna cada botón.
  - `badges` → solo suma lo que el rol puede ver (`bandeja`, `turnos.*`, `expedientes.*`, y `ajustes` para documentos).
- Produces: el layout arma `groups` filtrando cada ítem por permiso (Panorama: todos los staff; Bandeja `bandeja`; Turnos `turnos.todos`/`turnos.propios`; Médicos `medicos.ver`; Socios `socios.todos`/`socios.propios`; Expedientes `expedientes.*`; Dispensario `dispensario`; Catálogo `catalogo`; Finanzas `finanzas`; Ajustes `ajustes`); tras el login, redirigir a `ROLE_HOME[role]`; `/admin` (Panorama) muestra solo tarjetas de lo que el rol puede ver.

- [ ] **Step 1: Write failing tests:** (a) test de "mapa de permisos del menú": función pura `navFor(role): string[]` (en `src/components/admin/nav-config.ts`) con casos — presidente ve todo; administración no ve Finanzas ni Ajustes; tesorería ve solo Panorama, Socios y Finanzas; médico ve Turnos, Socios y Expedientes y no ve Médicos ni Finanzas; (b) `ROLE_HOME` aplicado en el destino post-login para `medico` y `tesoreria`.
- [ ] **Step 2: Run** los tests nuevos — Expected: FAIL.
- [ ] **Step 3: Implement** `nav-config.ts` y el refactor mecánico siguiendo el mapeo. Actualizar los tests existentes que mockean `requireRole` para que mockeen `requirePermission`/`requireAnyPermission`.
- [ ] **Step 4: Verify:** `grep -rn "requireRole\|hasRole(" src` solo debe encontrar la definición, y luego borrar ambas funciones de `roles.ts` y repetir el grep (sin resultados). `npx tsc --noEmit`, `npx eslint src` y `npx vitest run` pasan.
- [ ] **Step 5: Verificar en navegador** con la cuenta Presidente actual: el menú y todas las pantallas siguen igual que antes (nada se perdió).
- [ ] **Step 6: Commit**
```bash
git add -A src
git commit -m "refactor(roles): permisos por módulo en páginas, acciones y menú"
```

---

### Task 4: "Roles de la ONG" en Ajustes

**Files:**
- Create: `src/lib/auth/role-rules.ts` + `role-rules.test.ts`
- Create: `src/app/admin/ajustes/roles/actions.ts`, `src/app/admin/ajustes/roles/page.tsx`
- Create: `src/components/admin/ajustes/roles-table.tsx`, `src/components/admin/ajustes/invite-user-dialog.tsx`
- Modify: `src/components/admin/ajustes/ajustes-nav.tsx` (nueva entrada "Roles de la ONG")

**Interfaces:**
- Consumes: `requirePermission("roles")`, `ROLES`, `ROLE_LABEL`, `createAdminClient`.
- Produces:
  - Reglas puras en `role-rules.ts`: `validateRoleChange(input: { actorId: string; targetId: string; newRole?: Role; newActive?: boolean; users: { id: string; role: Role; active: boolean }[] }): { ok: true } | { ok: false; error: "propio_rol" | "ultimo_presidente" | "no_encontrado" }`
  - Acciones (todas `requirePermission("roles")`, usan service_role): `listOrgUsers(): Promise<OrgUser[]>` (`{ id, email, full_name, role, active, doctor_id, doctor_name, last_sign_in_at }`), `inviteUser(input: { email: string; full_name: string; role: Role; doctor_id?: string }): Promise<{ ok: boolean; error?: "email_invalido" | "ya_existe" | "medico_requiere_ficha" | "ficha_ocupada" | "error" }>`, `setUserRole(userId: string, role: Role, doctorId?: string | null)`, `setUserActive(userId: string, active: boolean)`; todas devuelven `{ ok: boolean; error?: string }` y aplican `validateRoleChange`.

- [ ] **Step 1: Write failing tests** de `validateRoleChange`: el actor no puede cambiar su propio rol ni desactivarse (`propio_rol`); bajar de rol o desactivar al único Presidente activo → `ultimo_presidente`; bajar a un Presidente cuando hay otro activo → ok; objetivo inexistente → `no_encontrado`; cambiar a un Médico a Tesorería → ok. Tests de `inviteUser` (mock del cliente admin): email mal formado → `email_invalido`; rol `medico` sin `doctor_id` → `medico_requiere_ficha`; `doctor_id` ya vinculado a otra cuenta → `ficha_ocupada`; caso feliz llama `auth.admin.inviteUserByEmail` y actualiza `profiles` con el rol (el perfil lo crea el trigger como `paciente`).
- [ ] **Step 2: Run** `npx vitest run src/lib/auth src/app/admin/ajustes/roles` — Expected: FAIL.
- [ ] **Step 3: Implement** las reglas, las acciones y la página: tabla con nombre, email, rol (select), médico vinculado (select de fichas libres, visible si el rol es Médico), estado (activo/desactivado) y último ingreso; botón "Invitar usuario" con diálogo (email, nombre, rol, médico). Desactivar = `profiles.active = false` más cierre de sesión (`auth.admin.signOut(userId)` si está disponible). Mostrar los errores con mensajes es-AR. Agregar la entrada al menú de Ajustes.
- [ ] **Step 4: Run** los tests, `tsc` y `eslint` — Expected: PASS.
- [ ] **Step 5: Verificar en navegador** como Presidente: se lista a todos los usuarios, se invita a un email de prueba (si el SMTP de Supabase está configurado), se cambia un rol y se desactiva un usuario; no se puede tocar la propia fila.
- [ ] **Step 6: Commit**
```bash
git add -A src
git commit -m "feat(roles): pantalla Roles de la ONG en Ajustes"
```

---

### Task 5: Experiencia del Médico (agenda, horarios y pacientes propios)

**Files:**
- Create: `src/lib/auth/scope.ts` + `scope.test.ts`
- Create: `src/app/admin/mis-horarios/page.tsx`
- Modify: `src/app/admin/turnos/page.tsx`, `src/app/admin/turnos/actions.ts`, `src/app/admin/expedientes/*`, `src/app/admin/socios/actions.ts` y `page.tsx`, `src/app/admin/medicos/actions.ts` (horarios), `src/components/admin/turnos/calendar-toolbar.tsx`

**Interfaces:**
- Consumes: `Profile`, `canProfile` (Task 2).
- Produces:
  - `scopeDoctorId(profile: Profile): string | null | "all"` — `"all"` para quien tiene `turnos.todos`; el `doctor_id` para un Médico vinculado; `null` para un Médico sin ficha.
  - `assertOwnsDoctor(profile: Profile, doctorId: string): void` (lanza si el médico pide otra ficha)
  - `assertOwnsAppointment(profile: Profile, appointment: { doctor_id: string }): void`
  - `patientContactIds(db, doctorId: string): Promise<string[]>` (contactos con turno o expediente de ese médico)

- [ ] **Step 1: Write failing tests** de `scope.ts`: Presidente/Administración → `"all"`; Médico con ficha → su id; Médico sin ficha → `null`; `assertOwnsAppointment` lanza para el turno de otro médico y pasa con el propio.
- [ ] **Step 2: Run** `npx vitest run src/lib/auth/scope.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `scope.ts`. Turnos: si el rol es Médico, `page.tsx` fija el médico a su ficha, no muestra los chips ni acepta `?medico=` ajeno (lo ignora), y con `null` muestra "Tu cuenta todavía no está vinculada a un médico. Pedile al Presidente que la vincule."; las acciones de turnos (`setAppointmentStatus`, `rescheduleAppointment`, `updateAppointmentDetails`, `bookAppointment`, `getAppointment`, `getRescheduleSlots`) llaman `assertOwnsAppointment`/`assertOwnsDoctor` cuando el rol no es `turnos.todos`. Expedientes y Socios: un Médico solo lista y abre los de `patientContactIds`; con ficha nula, lista vacía.
- [ ] **Step 4: "Mis horarios":** página con `AvailabilityEditor` y `TimeOffEditor` fijados a su ficha (`horarios.propios`); `setDoctorAvailability`, `addTimeOff`, `removeTimeOff` aceptan `horarios.todos` (cualquier ficha) o `horarios.propios` (solo la suya). Entrada en el menú del Médico.
- [ ] **Step 5: Run** `npx vitest run`, `tsc`, `eslint` — Expected: PASS. Agregar tests de acciones: Médico A pidiendo reprogramar el turno de Médico B → error; Médico sin ficha → lista vacía.
- [ ] **Step 6: Verificar en navegador** con una cuenta Médico vinculada: solo ve su agenda, marca "Ausente"/"Atendido", edita sus horarios, ve solo sus expedientes y socios.
- [ ] **Step 7: Commit**
```bash
git add -A src
git commit -m "feat(roles): agenda, horarios y pacientes propios del médico"
```

---

### Task 6: Migración `0025` — RLS por rol

**Files:**
- Create: `supabase/migrations/0025_roles_rls.sql`

**Interfaces:**
- Consumes: funciones `is_staff()`, `is_admin()`, `can_finance()`, `can_clinical()`, `my_doctor_id()` (migración `0024`).

- [ ] **Step 1: Write `0025_roles_rls.sql`** en una transacción, con `drop policy if exists` + `create policy` (nombres idénticos a los actuales) por tabla:
  - Tablas con `using (true)` para staff (`contacts`, `leads`, `consents`, `lead_events`, `conversations`, `messages`, `members`, `doctors`, `doctor_availability`, `doctor_time_off`, `strains`, `business_settings`, `profiles` directorio): `to authenticated using (public.is_staff())` (y `with check` equivalente). `strains` conserva su política `anon` de lectura de publicadas.
  - Finanzas (`finance_accounts`, `finance_categories`, `finance_movements`, `member_payments`, `suppliers`, `supplies`, `purchases`, `purchase_items`, `stock_movements`): `is_admin()` → `can_finance()`. Las funciones `finance_transfer`, `finance_register_member_payment` y `finance_register_purchase` cambian su chequeo interno de `is_admin()` a `can_finance()`.
  - Clínico: `dispensations` → `can_clinical()`; `reprocann_cases` y `case_events` → `can_clinical() and (public.my_doctor_id() is null or doctor_id = public.my_doctor_id())` (para `case_events`, vía `exists` sobre su expediente); `appointments` → `is_staff() and (public.my_doctor_id() is null or doctor_id = public.my_doctor_id())` y que Tesorería no las lea (`current_app_role() <> 'tesoreria'`).
  - `org_documents` queda en `is_admin()` (Presidente).
  - Comentario inicial con el procedimiento: respaldo, aplicar, y consultas de verificación; y un bloque de reversión (`0025_down`) como comentario con las políticas originales.
- [ ] **Step 2: Revisión cruzada:** listar con `grep -n "create policy" supabase/migrations/*.sql` y comprobar que cada política afectada está en `0025` y que ninguna tabla clínica o financiera quedó con `using (true)`.
- [ ] **Step 3: Commit**
```bash
git add supabase/migrations/0025_roles_rls.sql
git commit -m "feat(roles): RLS por rol (migración 0025)"
```
- [ ] **Step 4 (aviso al usuario):** solo después de que el usuario confirme que `0024` y las Tasks 3–5 funcionan con su cuenta: respaldo y aplicar `0025_roles_rls.sql`; luego probar entrar como Presidente, Tesorería y Médico y confirmar que cada uno ve lo suyo.
