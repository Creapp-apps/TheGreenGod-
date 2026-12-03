# Roles de la ONG — diseño

## Intención
Hoy hay dos roles (`admin`, `agente`) con permisos casi todo-o-nada. La ONG necesita cinco roles reales y que el **Presidente**, máxima autoridad al contratar el servicio, los asigne desde Ajustes → "Roles de la ONG". Esto desbloquea que el médico use el sistema (su agenda, sus horarios, sus pacientes) y que Tesorería y Administración vean solo lo suyo.

## Roles y permisos (aprobados por el usuario)
Roles: **Presidente, Administración, Tesorería, Médico, Paciente** (este último reservado, sin acceso al panel por ahora).

| Permiso | Presidente | Administración | Tesorería | Médico |
|---|---|---|---|---|
| Bandeja y Leads | ✔ | ✔ | — | — |
| Socios | ✔ todo | ✔ crear y editar | solo lectura | solo sus pacientes |
| Turnos (agenda) | ✔ todos los médicos | ✔ todos los médicos | — | solo su agenda; marca atendido/ausente |
| Horarios del médico | ✔ | ✔ | — | ✔ solo los suyos |
| Expedientes REPROCANN + código de vinculación | ✔ | ✔ | — | ✔ solo sus pacientes |
| Dispensario y Catálogo | ✔ | ✔ | — | — |
| Finanzas (caja, cuotas, insumos, compras) | ✔ | — | ✔ | — |
| Eliminar socio, turno o lead | ✔ | — | — | — |
| Médicos (alta y baja) | ✔ | — | — | — |
| Ajustes y "Roles de la ONG" | ✔ | — | — | — |

Confirmado por el usuario: Tesorería no ve datos de salud (código, expediente, dispensas) y Administración no ve Finanzas.
"Pacientes de un médico" = contactos con al menos un turno con ese médico, o con un expediente asignado a él.

## Objetivos
- Un rol único por usuario, asignado solo por el Presidente.
- Matriz de permisos en **un solo módulo puro y testeado**; todas las páginas, acciones y el menú lateral la consultan (se reemplaza `requireRole("admin"|"agente")`).
- Pantalla **Ajustes → Roles de la ONG**: lista de usuarios (nombre, email, rol, médico vinculado, estado), invitar por email con rol, cambiar rol, vincular un usuario Médico a su ficha de Médicos, desactivar/reactivar.
- Cuentas actuales sin perder acceso: `admin` → Presidente, `agente` → Administración.
- Experiencia del Médico: menú reducido; Turnos fijado a su agenda (sin selector de médico); "Mis horarios" para editar su disponibilidad y ausencias; Expedientes y Socios filtrados a sus pacientes.
- Bloqueo también en la base de datos para lo sensible: finanzas (Presidente + Tesorería), datos clínicos (Presidente, Administración, Médico), y turnos/expedientes del médico limitados a los suyos.

## No-objetivos
- UI de Paciente (se evalúa más adelante); el rol existe pero no entra al panel.
- Roles múltiples por usuario o permisos personalizados por usuario.
- Aislamiento por fila en la base para Socios/contactos del médico (ahí el filtro es en la aplicación; se documenta como límite).
- Rediseño de Socios (proyecto siguiente).

## Anti-objetivos
- Que el Presidente pueda quedarse sin acceso (borrarse, bajarse el rol o desactivarse siendo el último Presidente activo).
- Que un usuario con rol sin acceso (Paciente, desactivado) pueda leer datos por la API de la base aunque no vea el panel.
- Que una cuenta existente pierda acceso en la migración.

## Restricciones
- Next.js de esta versión: leer `node_modules/next/dist/docs/` antes de escribir código (AGENTS.md).
- Supabase: perfiles en `public.profiles` (hoy `role in ('admin','agente')`, sin policies de escritura: solo service_role). Las políticas RLS existentes usan `is_admin()` (finanzas, org docs) o `using (true)` para cualquier autenticado (~30 políticas).
- Invitaciones con `auth.admin.inviteUserByEmail` (service_role, solo servidor); depende de que el proyecto Supabase tenga SMTP y la URL de redirección configuradas.
- Las migraciones SQL **no se pueden probar contra la base real desde esta sesión**: se escriben con cuidado, se revisan y las aplica el usuario (con respaldo previo).
- Copy es-AR con voseo.

## Approaches considerados
Dónde vive la lógica de permisos:
- **A. Matriz por permiso en un módulo + RLS reforzada en lo sensible (elegida).** Cada pantalla/acción pide un permiso (`finanzas`, `socios.escribir`, `agenda.propia`…), no un rol. Agregar o cambiar un rol toca un solo archivo; la base protege finanzas y clínica.
- B. Jerarquía lineal de roles como la actual (`RANK`): no encaja, porque Tesorería y Médico no son "más" ni "menos" que Administración.
- C. Todo solo en RLS: más seguro, pero cada cambio de permisos exige migraciones y no se puede probar acá.

## Diseño

**Datos (migración `0024_roles.sql`):**
- `profiles.role` pasa a `check in ('presidente','administracion','tesoreria','medico','paciente')`; backfill `admin→presidente`, `agente→administracion`.
- Nuevas columnas: `profiles.doctor_id uuid unique references doctors(id) on delete set null` (solo para rol `medico`) y `profiles.active boolean not null default true`.
- El alta automática de perfil (`handle_new_user`) pasa a crear `paciente` (sin acceso); el rol real lo fija la invitación.
- Funciones `security definer` estables: `current_role()`, `is_staff()` (presidente, administración, tesorería, médico, activo), `is_admin()` (se mantiene con el significado "Presidente activo", para no romper políticas existentes), `can_finance()` (presidente, tesorería), `can_clinical()` (presidente, administración, médico), `my_doctor_id()`.
- Políticas: las ~30 con `using (true)` pasan a `is_staff()`; finanzas y org docs a `can_finance()` / `is_admin()`; `reprocann_cases`, `case_events`, `dispensations` a `can_clinical()`; `appointments` y `reprocann_cases` del médico limitados a `doctor_id = my_doctor_id()` (Presidente y Administración ven todo).
- Un índice/trigger impide dejar el sistema sin Presidente activo.

**Código:**
- `src/lib/auth/permissions.ts` (puro): `type Role`, `type Permission`, `PERMISSIONS: Record<Permission, Role[]>`, `can(role, permission)`, `ROLE_LABEL`, `ROLE_HOME` (a dónde cae cada rol al entrar).
- `src/lib/auth/roles.ts`: `Profile` suma `doctor_id` y `active`; `requirePermission(permission)` reemplaza a `requireRole` (usuario inactivo o sin permiso → `/acceso-denegado`); `can(profile, permission)` para la UI. `requireRole`/`hasRole` se eliminan al terminar el refactor.
- Refactor mecánico de todos los sitios que hoy llaman `requireRole`/`hasRole` (~60), mapeando cada uno a su permiso; el layout arma el menú lateral según los permisos del rol.
- Médico: `getScopedDoctorId(profile)`; Turnos, Expedientes y Socios filtran por él; la acción de reprogramar/estado verifica que el turno sea suyo. Página "Mis horarios" que reutiliza `AvailabilityEditor` y `TimeOffEditor` limitados a su ficha.
- Badges del menú (`/api/admin/badges`) calculan solo lo que el rol puede ver.

**Pantalla "Roles de la ONG"** (`/admin/ajustes/roles`, solo Presidente): tabla de usuarios con acciones de invitar, cambiar rol, vincular médico y desactivar. Reglas: no se puede cambiar el propio rol ni desactivarse; no se puede dejar al sistema sin Presidente activo; invitar a un Médico exige elegir su ficha libre en Médicos. Las altas y cambios usan service_role en el servidor.

## Queda a criterio del constructor
Textos exactos y estilo de la pantalla, el orden del menú por rol, el diseño del correo de invitación (el de Supabase por defecto es válido), tests de interfaz.
