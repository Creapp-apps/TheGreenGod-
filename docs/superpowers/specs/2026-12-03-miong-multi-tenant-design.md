# MiONG — plataforma multi-tenant para ONG cannábicas con REPROCANN — diseño

> Estado: **APROBADA por el responsable (2026-12-03)**. P3 y P7 confirmadas; modo ruta `miong.com.ar/[slug]` DESCARTADO (rige el subdominio por ONG, §21). Nada de esto está implementado. Hoy se trabaja en modo desarrollo, sin datos sensibles reales.
> Origen: la plataforma se construyó para una sola ONG (The Green God). Se convierte en producto multi-tenant bajo la marca **MiONG**.
> Lectura recomendada para quien la ejecute: §1–§4 (qué y por qué), §6 (el contrato de aislamiento), §12 (tests), §13 (fases). El resto es detalle de cada pieza.

---

## 1. Intención y por qué

**Qué.** Que muchas ONG cannábicas (cultivo solidario, REPROCANN, Ley 27.350) usen la misma plataforma, cada una con **sus** datos, **su** marca, **su** dominio, **sus** usuarios y **sus** integraciones, sin poder ver jamás nada de otra.

**Por qué.** The Green God demostró que el producto (CRM omnicanal + bot + turnos médicos + expediente REPROCANN + socios + finanzas + dispensario + sitio público) resuelve un problema real de las ONG del rubro. Replicarlo instalación por instalación no escala; un producto único operado por MiONG sí.

**Qué significa que salga bien.** Una ONG nueva se da de alta en minutos, queda aislada de las demás por construcción (no por disciplina), y The Green God sigue funcionando sin que sus usuarios noten el cambio.

**Lo que hace esto delicado.** La plataforma maneja **datos sensibles de salud** (Ley 25.326, art. 7). En multi-tenant, el peor fallo posible es que una ONG vea datos de otra. Toda decisión de este documento se subordina a eso.

---

## 2. Decisiones aprobadas

Decididas por el responsable del producto (no son propuestas, no se reabren sin él):

| # | Decisión |
|---|---|
| D1 | **Alcance:** solo ONG cannábicas con REPROCANN. REPROCANN **no** se vuelve un módulo opcional ni se generaliza a otros rubros. |
| D2 | **Aislamiento:** base de datos **compartida** (un solo proyecto Supabase) con aislamiento por fila. Tests de aislamiento **estrictos y minuciosos**: son un entregable de primera clase, no un extra. |
| D3 | **Identificación de la ONG:** por **dominio propio**; si no tiene, `www.miong.com.ar/[slug]`. |
| D4 | **Roles 100 % por ONG.** Una persona que trabaja en varias ONG tiene **una cuenta (email + contraseña) distinta en cada una**. No hay sesión ni identidad compartida entre ONG. |
| D5 | **Integraciones propias de cada ONG** (Meta/Instagram/WhatsApp, Mercado Pago a futuro): credenciales por ONG. |
| D6 | **Tema de marca por ONG** (logo, colores, textos). |
| D7 | **Rol superadmin de MiONG** a nivel plataforma. |
| D8 | **The Green God es la ONG n.º 1**, con sus datos actuales migrados in situ. |

Decisiones de diseño tomadas a partir de las anteriores (aprobadas en la conversación del 2026-12-03):

| # | Decisión |
|---|---|
| A1 | **Identidad:** una cuenta de Supabase Auth por (persona, ONG), con email **interno sintético**. La persona escribe su email real; la ONG se resuelve por el dominio/slug; internamente se autentica con el alias. Recuperación de contraseña **propia** (no la de Supabase). Ver §7. |
| A2 | **Aislamiento:** columna `tenant_id` en todas las tablas + **política RLS restrictiva por tabla** (`tenant_id = current_tenant_id()`, con el tenant tomado del token). El acceso server-side que hoy usa `service_role` pasa por un cliente **atado a la ONG**; el cliente crudo queda prohibido por lint y tests. Ver §6. |
| A3 | **Ruteo:** `proxy.ts` resuelve la ONG por dominio o por `miong.com.ar/[slug]` y reescribe a una ruta interna. Todos los enlaces internos pasan por un helper `tHref()`. Ver §8. |

---

## 3. Estado actual (relevado el 2026-12-03)

Todo lo de abajo está **verificado en el repo**; el ejecutor debe volver a medirlo (los números cambian) con los comandos de §3.3 antes de empezar.

### 3.1 Stack
Next.js 16.4 (App Router, `proxy.ts`), React 19, Tailwind v4, Supabase (`@supabase/ssr`, `@supabase/supabase-js`), AI SDK v7 (`ai`) con Vercel AI Gateway, `pdf-lib`, GSAP/Lenis/motion, vitest (102 archivos, ~1145 tests). Gestor: pnpm. Deploy: Vercel. Rama de trabajo actual: `feat/agenda-fluida`; `main` es la base.
**`AGENTS.md` del repo avisa que este Next.js tiene cambios incompatibles: antes de escribir código de ruteo/proxy/caché, leer `node_modules/next/dist/docs/` correspondiente.**

### 3.2 Base de datos
- 25 migraciones (`supabase/migrations/0001…0025`). No existe `supabase/config.toml` (nunca se hizo `supabase init`). Hay constancia de que, en fases tempranas, las migraciones **no se habían aplicado contra un Supabase real**: validar que aplican limpias sobre una base vacía es precondición (Fase 0).
- ~29 tablas en `public`: `appointments`, `asociacion_borradores`, `business_settings`, `case_events`, `consents`, `contacts`, `conversations`, `dispensations`, `doctor_availability`, `doctor_time_off`, `doctors`, `finance_accounts`, `finance_categories`, `finance_movements`, `lead_events`, `leads`, `member_payments`, `members`, `messages`, `org_documents`, `profiles`, `public_submissions`, `purchase_items`, `purchases`, `reprocann_cases`, `stock_movements`, `strains`, `suppliers`, `supplies`. **Ninguna tiene `tenant_id`.**
- ~113 `create policy`. Las políticas se apoyan en funciones centrales `security definer`: `current_app_role()`, `is_staff()`, `is_admin()`, `can_finance()`, `can_clinical()`, `can_front_office()`, `my_doctor_id()`, `is_my_patient(uuid)`. Eso permite enganchar el aislamiento en pocos puntos, pero **cada tabla igual necesita su política restrictiva**.
- RPC transaccionales `security definer`: `advance_case`, `create_case`, `requeue_reminders`, `lead_drawer`, `finance_transfer`, `finance_register_member_payment`, `finance_register_purchase`, además de triggers `guard_last_presidente`, `guard_medico_*`, `finance_movements_immutable`, `handle_new_user`.
- **Fugas multi-tenant ya presentes** que hay que cerrar: `profiles: staff lee directorio` con `using (true)` (lee cualquier autenticado); `business_settings` con `select … using (true)`; unicidad global en `members_dni_uidx (dni)`, `suppliers.name`, `finance_accounts.name`/`kind`, `finance_categories.name`, `strains.slug`, `conversations (channel, external_id)`, `org_documents.file_path`; secuencia global `dispensation_ticket_seq` y `ticket_number unique`; `business_settings.key` como **clave primaria** (un solo juego de ajustes); índice parcial `reprocann_cases_one_active (contact_id)`.
- Exclusion constraint anti doble reserva (`appointments_no_overlap`, `btree_gist`): hoy global por médico; sigue correcto si `doctor_id` pertenece a un solo tenant (garantizado por FK compuesta, §5.3).
- Storage: 5 buckets (`doctor-photos`, `strain-images`, `landing-media`, `finance-receipts`, `org-documents`); algunos públicos, otros privados accedidos solo con `service_role`.

### 3.3 Aplicación
- **`service_role` (`createAdminClient`)**: ~12 archivos de producción (`admin/ajustes/*`, `admin/medicos`, `admin/turnos`, `admin/catalogo`, `admin/leads-lista`, `admin/conversation-actions`, `lib/meta/inbox`, `lib/turnos/public-booking`, `lib/landing/*`, `lib/site-copy/public`, `dispensario/[id]/ticket`, acciones públicas). Saltea RLS: ahí un `tenant_id` olvidado es una fuga.
- **Auth:** `requireUser()` usa `getClaims()`; `requireStaff/requireRole/requirePermission` en `src/lib/auth/roles.ts`; matriz de permisos pura en `src/lib/auth/permissions.ts` (roles: presidente, administracion, tesoreria, medico, paciente). El Presidente crea usuarios con `auth.admin.createUser` desde `src/app/admin/ajustes/roles/actions.ts` (también `updateUserById`, `deleteUser`, ban).
- **Ruteo:** `src/proxy.ts` solo cubre `/admin` y `/admin/:path*` (refresca sesión). El sitio público vive en `src/app/(public)`; `/login` y `/acceso-denegado` en la raíz.
- **Integraciones:** Meta por variables de entorno únicas (`META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_GRAPH_TOKEN`, `PAGE_ID`, `IG_USER_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_CHAT_NUMBER`). Un solo webhook `/api/webhooks/meta` que verifica firma con un solo secreto. Bot en `src/lib/bot/*` (máquina de estados + NLU con Claude vía AI Gateway: `AI_GATEWAY_API_KEY`, `BOT_NLU_MODEL`).
- **Crons** (`vercel.json`): `/api/cron/limpiar-borradores` (diario), `/api/cron/inactividad` (cada minuto), `/api/cron/instagram-sync` (cada minuto). Autenticados con `CRON_SECRET`. Hoy operan sobre "la" ONG.
- **Marca hardcodeada:** "The Green God" aparece ~41 veces en ~30 archivos (layouts/metadata, `brand-mark`, `core-mark`, footer, splash, chat-widget, formularios, `bot/copy.ts`, `publico/chat-script.ts`, `publico/guias.ts`, `asociacion/declaracion-pdf.ts`, `dispensario/ticket-pdf.ts`, `dispensario/logo-data.ts`, textos legales). Los colores viven en tokens CSS (`--color-pub-*`, y alias `--color-m-*` del sistema móvil) en `src/app/globals.css`. Los textos del sitio son editables por la ONG (`business_settings` clave `site_copy`).
- **Enlaces internos:** ~74 `href="/…"` en ~41 archivos y ~30 llamadas a `router.push/replace/redirect`.
- **Env sensibles por instalación:** `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_PEPPER`, `CRON_SECRET`, `SITE_URL`.

### 3.4 Comandos de relevamiento (re-ejecutar al empezar)
```bash
ls supabase/migrations | wc -l
grep -hoiE "create table (if not exists )?(public\.)?[a-z_]+" supabase/migrations/*.sql | awk '{print $NF}' | sort -u
grep -hi "create policy" supabase/migrations/*.sql | wc -l
grep -rl "createAdminClient\|SERVICE_ROLE\|service_role" src
grep -rhoE "href=(\"|\{[\`\"'])/[^\"'\`]*" src | wc -l
grep -rIl "Green God\|greengod" src public
```

---

## 4. Objetivos, no-objetivos y anti-objetivos

### Objetivos
1. Aislamiento total entre ONG, **garantizado por la base de datos** y verificado por una suite automática que falle ante cualquier tabla, función, bucket o ruta nueva sin aislamiento.
2. Identificación de la ONG por dominio propio o `miong.com.ar/[slug]`, con sesiones que no se mezclan nunca.
3. Cuentas, roles y permisos 100 % por ONG; superadmin de plataforma separado.
4. Integraciones (Meta/WhatsApp/Instagram) con credenciales por ONG, cifradas.
5. Tema de marca por ONG (logo, colores, textos, documentos PDF, metadatos), con marca MiONG en las superficies de plataforma.
6. Alta, suspensión, exportación y baja de ONG operables por el superadmin.
7. Migrar The Green God a ONG n.º 1 sin pérdida de datos ni interrupción perceptible.
8. Mantener el rendimiento (índices con `tenant_id` al frente, RLS sin subconsultas costosas por fila).

### No-objetivos (explícitos)
- Otros rubros: no se generaliza REPROCANN ni el dominio cannábico (D1).
- Una sola identidad por persona entre ONG, "cambiar de ONG" con una sesión, SSO entre ONG (D4).
- Base de datos o esquema por ONG (D2).
- Marketplace/relaciones entre ONG, datos compartidos entre ONG.
- Cobro automático a las ONG en la primera entrega: se deja el **modelo de datos y los límites** listos (§11); el proveedor de cobro es una decisión pendiente (§15).
- App nativa. (El sistema móvil web ya existe; sigue siendo web.)
- Rediseño de la UI: ya hecho en el trabajo previo (kit móvil, rueda selectora). Solo se parametriza el tema.

### Anti-objetivos (fracasos aunque "funcione")
- Que exista **un** camino, por oscuro que sea, por el que una ONG lea o escriba datos de otra.
- Que el aislamiento dependa de que el desarrollador "se acuerde" de filtrar por tenant.
- Que un `tenant_id` pueda llegar del cliente (header, body, query, cookie sin firmar) y ser creído.
- Que una caché (React `cache`, `use cache`, ISR, CDN) sirva a una ONG el contenido de otra.
- Que los logs, errores o métricas contengan datos de salud o PII.
- Que migrar The Green God requiera pérdida de datos o una caída larga.

---

## 5. Modelo de datos

### 5.1 Tablas nuevas (esquema `public`, todas con RLS activada y sin acceso de `anon`)

```
tenants
  id uuid pk default gen_random_uuid()
  slug text not null unique        -- minúsculas, [a-z0-9-], 3–40, no reservado (§8.4)
  name text not null               -- nombre público de la ONG
  legal_name text, cuit text
  status text not null check in ('provisioning','active','suspended','cancelled')
  plan_id uuid references plans(id)
  created_at, updated_at, suspended_at, cancelled_at, purge_after

tenant_domains
  id uuid pk, tenant_id uuid not null references tenants
  hostname text not null unique    -- normalizado, sin puerto, lowercase; único GLOBAL
  kind text check in ('custom','platform')   -- platform = miong.com.ar (modo ruta)
  verified_at timestamptz, verification_token text, is_primary boolean
  -- una ONG puede tener varios dominios; exactamente uno primario.

tenant_branding            -- 1:1 con tenants
  tenant_id uuid pk references tenants
  display_name text, tagline text
  logo_mark_path, logo_wordmark_path, favicon_path, og_image_path   -- rutas en storage (prefijo tenant)
  color_primary text, color_primary_dark text, color_tint text, color_accent text,
  color_night text, color_on_night text, color_on_night_dim text, color_line text,
  color_mist text, color_ink text, color_muted text   -- hex validados; contraste verificado al guardar (§9.2)
  updated_at

tenant_integrations        -- credenciales cifradas; solo service_role de plataforma las lee
  id uuid pk, tenant_id uuid not null references tenants
  provider text check in ('meta','mercadopago','whatsapp','instagram')
  webhook_key text unique       -- opaco, aleatorio, para /api/webhooks/meta/[webhookKey]
  public_identifiers jsonb      -- page_id, ig_user_id, waba_id, phone_number_id (no secretos, indexados)
  secrets_encrypted bytea       -- AES-256-GCM, ver §10.1
  key_version int, status text, last_ok_at, last_error_at
  unique (tenant_id, provider)
  unique on cada identificador público relevante: (provider, page_id), (provider, phone_number_id)… (global)

tenant_users               -- mapa de identidad (A1)
  auth_user_id uuid pk references auth.users on delete cascade
  tenant_id uuid not null references tenants
  login_email text not null           -- email REAL escrito por la persona (normalizado lower)
  alias_email text not null unique    -- sintético, el que usa Supabase Auth (§7.1)
  unique (tenant_id, login_email)     -- una persona = un usuario por ONG
  created_at, disabled_at

platform_admins
  auth_user_id uuid pk references auth.users on delete cascade
  role text check in ('owner','support','readonly')
  -- viven en un tenant "plataforma" (tenants.slug = '_platform', status active) para no tener excepciones

plans, tenant_limits      -- §11 (cupos: usuarios staff, socios, mensajes/mes, almacenamiento, módulos)
tenant_usage_daily        -- métricas de uso por ONG (mensajes, llamadas NLU, almacenamiento)
platform_audit_log        -- quién (superadmin) hizo qué sobre qué ONG; solo-agregar (§11.4)
tenant_counters           -- contadores por ONG (ej. ticket de dispensa): (tenant_id, key) pk, value bigint
password_resets, login_throttle   -- recuperación y anti-fuerza-bruta por (tenant, login_email, IP) (§7.3)
```

### 5.2 Cambios sobre las ~29 tablas existentes
1. Agregar `tenant_id uuid not null references tenants(id)` (con el procedimiento expandir/contraer de §14). Valor por defecto para insertar desde sesión autenticada: `current_tenant_id()`; **inmutable** (trigger `forbid_tenant_change`).
2. Reemplazar toda unicidad global por unicidad **por ONG**: `(tenant_id, dni)` parcial, `(tenant_id, name)`, `(tenant_id, slug)`, `(tenant_id, channel, external_id)`, `(tenant_id, file_path)`, etc.
3. `business_settings`: PK pasa a `(tenant_id, key)`.
4. `dispensation_ticket_seq` global → numeración por ONG con `tenant_counters` y `unique (tenant_id, ticket_number)`. *(Fase 1: lo hace el trigger `assign_ticket_number()`, sin parámetros, con la ONG de la fila; la clave `'ticket'` queda reservada para él, 0033. La secuencia vieja queda sin uso hasta borrarla en la Fase 7.)*
5. `reprocann_cases_one_active`: índice único parcial ya es por `contact_id`; como el contacto es de un tenant, queda correcto, pero se reescribe `(tenant_id, contact_id)` por claridad.
6. `profiles`: agrega `tenant_id`; `id` sigue siendo `auth.users.id`. Una `profiles` por usuario/ONG (consistente con A1).
7. Índices: todo índice existente se revisa para que `tenant_id` sea la **primera** columna cuando la consulta típica filtra por ONG. Nuevo índice `(tenant_id, …)` para cada FK usada en joins.

### 5.3 Claves foráneas consistentes por ONG (defensa en profundidad)
Una fila de la ONG A **no puede referenciar** una fila de la ONG B aunque un bug o un atacante lo intente. Para cada FK entre tablas de tenant:
- Agregar `unique (tenant_id, id)` en la tabla padre.
- Reemplazar la FK `child.parent_id → parent.id` por la FK compuesta `(tenant_id, parent_id) → parent (tenant_id, id)`.
- Test automático (§12.3) que enumera todas las FK de `public` y falla si alguna entre tablas de tenant no es compuesta.

---

## 6. Contrato de aislamiento (el corazón del diseño)

### 6.1 Cómo se conoce el tenant en la base
- Cada usuario de Supabase Auth pertenece a **una** ONG (A1). El `tenant_id` va en `app_metadata` del usuario (solo escribible con service_role). **No hace falta Custom Access Token Hook** (spike S2): Supabase ya copia `app_metadata` al JWT y el cliente no puede modificarlo.
- Alta de perfil (Fase 1, 0027/0032): GoTrue (`admin.createUser`) inserta el usuario **sin** `app_metadata` y lo escribe en un `UPDATE` posterior. Por eso el perfil lo crea el trigger `on_auth_user_tenant_set` cuando aparece un `tenant_id` válido (ONG `active` o `provisioning`); `handle_new_user` lo crea solo si el tenant ya viene en el insert. **Sin fallback** a una ONG por defecto: sin tenant válido no hay perfil (falla cerrada). Cambiar el tenant de un usuario con perfil falla.
- Función `public.current_tenant_id() returns uuid` — `stable`, `security invoker`, lee solo el claim del JWT, **directo de `request.jwt.claims`** (no llama a `auth.jwt()`: el rol `tenant_service` no tiene acceso al esquema `auth`). Para `tenant_service` usa el claim de primer nivel `tenant_id`; para el resto, `app_metadata.tenant_id`; nunca `user_metadata`. Se usa siempre como `(select public.current_tenant_id())` en políticas para que el planificador la evalúe una vez por consulta, no por fila.
- Si el JWT no trae `tenant_id` válido y activo, `current_tenant_id()` devuelve `null` y **ninguna política permite nada** (falla cerrada).
- Una ONG `suspended`/`cancelled` hace que `current_tenant_id()` devuelva `null` (consulta a `tenants.status` mediante una función `security definer`; la caché por transacción quedó pendiente) → corte inmediato de acceso aunque haya tokens vivos.

### 6.2 Políticas
Para **cada** tabla de tenant, en una migración generada (no escrita a mano) a partir de la lista de tablas:

```sql
alter table public.<t> enable row level security;
alter table public.<t> force row level security;

-- Restrictiva: se combina con AND con TODAS las políticas permisivas existentes (roles, etc.).
create policy tenant_isolation on public.<t>
  as restrictive
  for all
  to public            -- Fase 1: todos los roles (authenticated y tenant_service); service_role y postgres tienen bypassrls
  using      (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
```

- Las políticas **permisivas** por rol existentes se conservan; las funciones de rol (`current_app_role()`, `can_*`, `is_my_patient`) se reescriben para que **también** exijan `profiles.tenant_id = current_tenant_id()` (defensa doble).
- `anon` y `public`: `revoke all` sobre todo `public.*` y las funciones; `alter default privileges` para que lo nuevo nazca revocado. El sitio público **no** habla con la base como `anon`: lo hace el servidor con el cliente atado a la ONG (§6.3).
- `profiles: staff lee directorio` y `business_settings … using (true)` se eliminan (quedan cubiertas por la restrictiva + política de rol). *(Pendiente al cerrar la Fase 1: `staff lee directorio` y `public_read_published_strains` siguen; la restrictiva ya las acota a la ONG.)*
- `security definer` / RPC: **ninguna** acepta `tenant_id` por parámetro; lo toman de `current_tenant_id()`. Todas fijan `set search_path = public, pg_temp`. Las que insertan en varias tablas validan pertenencia de cada id recibido a la ONG actual. Lista a reescribir: `advance_case`, `create_case`, `requeue_reminders`, `lead_drawer`, `finance_transfer`, `finance_register_member_payment`, `finance_register_purchase`, `next_ticket_number` (nueva) y los triggers `guard_*`.
- Trigger `forbid_tenant_change` en toda tabla: `UPDATE` que cambie `tenant_id` → error.
- *(Fase 1, 0029)* `tenant_service`: rol `nologin noinherit nobypassrls`, con `select/insert/update/delete` (sin `TRUNCATE`) y una política permisiva `tenant_service_all` acotada a la ONG del token (nunca `using (true)`). Hoy es `FOR ALL` en las 29 tablas: se recorta a lo que necesita cada flujo al implementar `getTenantDb` (§6.3, Fase 3). `btree_gist` se movió al esquema `extensions`. `next_ticket_number` no existe: ver §5.2.4.

### 6.3 Acceso server-side sin saltarse la RLS (reemplazo de `service_role`)
Hoy ~12 archivos usan `service_role` y por eso se saltan la RLS. Regla nueva:

1. **`createAdminClient()` queda reservado a operaciones de plataforma** (superadmin, resolución inicial de ONG por dominio/webhook, crons que iteran ONG, jobs de aprovisionamiento). Vive en un módulo `src/lib/platform/db.ts` y solo se puede importar desde una **lista blanca** de rutas/archivos.
2. **Todo el resto usa `getTenantDb(tenantId)`** (`src/lib/tenant/db.ts`): devuelve un cliente de Supabase que ejecuta **como un rol de Postgres no privilegiado** (`tenant_service`, sin `bypassrls`) con un JWT de corta vida (≤ 60 s, firmado por el servidor) cuyo claim `tenant_id` es el de la ONG. Así **la misma política restrictiva** protege al servidor y al navegador; no hay una "puerta trasera" con otra lógica.
   - Para el sitio público (visitantes sin cuenta), el servidor usa este mismo cliente: el visitante no tiene credenciales, el servidor actúa con permisos de ONG acotados por las políticas de `tenant_service` (que se definen **más estrechas** que las del staff: solo lo que las acciones públicas necesitan — insertar contacto/lead/consent/turno/borrador/envío público, leer médicos activos y su disponibilidad, leer ajustes públicos).
   - **Spike obligatorio (Fase 0):** confirmar que el proyecto Supabase permite emitir JWT propios con `role = tenant_service` (secreto/clave de firma del proyecto) y que PostgREST aplica ese rol. Si no fuera viable, **plan B (aceptado):** envoltorio `getTenantDb()` que inyecta `tenant_id` en toda lectura/escritura (proxy del query builder tipado) + lint + los mismos tests; en ese caso se documenta que el aislamiento server-side es de aplicación y no de base, y se compensa con tests adicionales (§12.5). Decisión del plan B la toma el responsable del producto.
   - **Dos implementaciones tras la misma interfaz** (Fase 0, S1; obligatorio por §20 Q-B): `getTenantDb(tenantId)` se diseña con plan A (JWT `tenant_service`) y plan B (envoltorio que inyecta el filtro) intercambiables, hasta confirmar en el proyecto hospedado que acepta tokens HS256 con rol propio. El código que la usa no cambia entre una y otra.
3. **Lint/CI:** regla ESLint (o test de AST) que falla si `createAdminClient`, `createClient` de `@supabase/supabase-js` con la service key, o `SUPABASE_SERVICE_ROLE_KEY` aparecen fuera de la lista blanca. Test que la lista blanca coincide exactamente con el inventario aprobado.
4. `tenant_id` **nunca** se acepta de un input del usuario: ni body, ni query, ni header, ni cookie. Solo lo establece el servidor a partir de la ONG resuelta (§8) o del JWT.

### 6.4 Storage
- Todas las rutas empiezan con `<tenant_id>/…`. Políticas sobre `storage.objects` por bucket: `(storage.foldername(name))[1] = current_tenant_id()::text` para operaciones con sesión; el acceso del servidor pasa por `getTenantDb` o URL firmadas generadas para la ONG.
- Buckets públicos (`landing-media`, `doctor-photos`, `strain-images`): la lectura por URL es pública por definición; se deshabilita el **listado**, y las URL contienen `tenant_id` + nombre de archivo aleatorio (no adivinable). Buckets privados (`finance-receipts`, `org-documents`): solo URL firmadas, de corta vida, emitidas tras verificar pertenencia a la ONG.
- Migración de archivos existentes de TGG: mover a `<tenant_1>/…` y actualizar todas las columnas que guardan rutas (verificación por conteo y hash, §14).
- *(Fase 1, 0031)* Convención: `tenantPath(tenantId, path)` → `<tenant_id>/<path>`. Renombrar la fila de `storage.objects` con SQL no mueve el archivo, así que la migración **no** renombra objetos: **aborta** si encuentra objetos sin prefijo de ONG. Los archivos reales se mueven antes con la API de Storage (`docs/runbooks/storage-prefijo-ong.md`). La migración sí reescribe las rutas guardadas en la base y agrega `CHECK` para que cada ruta esté en la carpeta de la ONG de su fila.

### 6.5 Cachés y renderizado
- Prohibido contenido por-ONG en renderizado estático compartido: toda página que dependa de la ONG es **dinámica** y su clave de caché incluye `tenant_id`.
- Auditar `cache()` de React (por request: seguro), `unstable_cache`/`use cache`/`fetch` con `cache`, ISR y `generateStaticParams`. Cada uso recibe `tenant_id` en la clave y se agrega un test que falla si aparece una de estas APIs sin clave de ONG.
- Cabeceras: `Vary: Host` en respuestas públicas; `Cache-Control: private, no-store` en el panel.

---

## 7. Identidad y autenticación (A1)

### 7.1 Modelo
- Cada persona de una ONG tiene su `auth.users` propio. `auth.users.email` = **alias sintético** `u_<uuid>@t-<tenant_short>.id.miong.invalid` (dominio `.invalid`, nunca enrutable; evita colisión de email entre ONG). El `<uuid>` es aleatorio e independiente del id de Auth (no se deduce del id); `t-` lleva guion porque GoTrue rechaza `_` en el dominio (spike F2-S1).
- `tenant_users` mapea `(tenant_id, login_email)` ↔ `auth_user_id`/`alias_email`. El email real vive en `login_email` (y se muestra en la UI); **nunca** se envía correo a `alias_email`.
- `app_metadata = { tenant_id, tenant_role?: … }` se fija al crear el usuario. El rol sigue en `profiles.role`.
- Confirmación de email de Supabase **desactivada**: las cuentas las crea el Presidente (flujo existente `ajustes/roles`) o el alta de plataforma; el control de existencia/propiedad del email real se hace con el flujo de invitación (§7.3).

### 7.2 Login
1. Se resuelve la ONG por host/ruta (§8). Formulario: email real + contraseña.
2. Servidor: busca `tenant_users (tenant_id, login_email)`; si no existe, **responde con el mismo error genérico y mismo tiempo** (anti-enumeración). Autentica `signInWithPassword({ email: alias_email, password })`.
3. Anti-fuerza-bruta: `login_throttle` por `(tenant_id, login_email)` y por IP (ventanas y backoff); bloqueo temporal; sin revelar si el usuario existe.
4. La cookie de sesión es **por ONG** (§8.5). Una sesión de la ONG A es inservible en la ONG B (`tenant_id` del JWT ≠ ONG resuelta → se rechaza y se cierra la sesión).

### 7.3 Invitaciones y recuperación (propias)
- **Invitación:** el Presidente da el email real y el rol (como hoy); el servidor crea el usuario con alias y contraseña aleatoria inválida, y envía un enlace de un solo uso (token aleatorio de 256 bits, hash en `password_resets`, vence ≤ 24 h) al email **real** para fijar la contraseña.
- **Olvidé mi contraseña:** idem, vence ≤ 1 h, un solo uso, invalida los anteriores. Respuesta idéntica exista o no el email.
- El envío de correo requiere un proveedor transaccional (decisión pendiente, §15). Plantillas con la marca de la ONG.
- Cambiar el email real (`login_email`) exige reconfirmación al email nuevo; el alias **no** cambia.

### 7.4 Superadmin de plataforma
- Vive en el tenant técnico `_platform`; ingresa por el host de plataforma (p. ej. `app.miong.com.ar`, a definir §15), con **MFA obligatorio**.
- No existe "sesión de superadmin dentro de una ONG". El **acceso de soporte** a una ONG es una acción explícita, con motivo, de solo lectura por defecto, con vencimiento corto, registrada en `platform_audit_log` y visible para el Presidente de esa ONG. (Si una ONG no lo habilita, el soporte no entra.)

### 7.5 Roles
`ROLES` y `PERMISSIONS` (`src/lib/auth/permissions.ts`) no cambian: son por ONG y la matriz es la misma para todas. Se agrega `tenant` al contexto de `getSessionProfile()`. Tests existentes de permisos siguen valiendo.

---

## 8. Resolución de ONG y ruteo (A3)

### 8.1 Qué entra por dónde
| Request | ONG |
|---|---|
| `https://ong.org/turnos` (dominio propio verificado) | la de `tenant_domains.hostname = ong.org` |
| `https://www.miong.com.ar/mi-ong/turnos` | la de `tenants.slug = mi-ong` |
| `https://www.miong.com.ar/` y rutas de plataforma | marketing/plataforma de MiONG (no es una ONG) |
| host desconocido | 404 genérico (nunca una ONG por defecto) |

### 8.2 Implementación
- `src/proxy.ts` pasa a cubrir **todas** las rutas (excepto estáticos de Next). En cada request: normaliza `Host` (lowercase, sin puerto), resuelve ONG consultando `tenant_domains`/`tenants` (caché en memoria de proceso con TTL corto + invalidación al editar), **borra** cualquier header `x-tenant-*` entrante, y fija `x-tenant-id`/`x-tenant-slug` firmados (HMAC con secreto del servidor) para el resto del request.
- **Sin segmento `app/[tenant]`** (Fase 0, S5; P7 subdominio): cada ONG tiene su propio host (dominio propio o `slug.miong.com.ar`), así que la ONG sale del `Host` y no de la ruta. Las páginas se quedan donde están. El código de páginas obtiene la ONG con `getTenant()` (lee y **verifica la firma** del header; nunca confía en la URL), en cada Server Component y cada Server Action.
- Las páginas de `(public)`, `/admin`, `/login`, `/acceso-denegado` no se mueven. `/api/webhooks/meta`, `/api/cron/*`, `/api/admin/badges` se revisan caso por caso (§10).

### 8.3 `tHref()` y navegación
**Sin efecto (Fase 0, S5; P7 subdominio):** con un host por ONG los enlaces relativos ya quedan dentro de la ONG; **no** se implementa `tHref()` ni su regla de lint. Texto original, solo como referencia:
- Helper `tHref(path)` (server y client) devuelve `path` en modo dominio y `/<slug>${path}` en modo ruta. **Todos** los `href`, `router.push/replace`, `redirect()`, `Link`, formularios con `action`, `revalidatePath`, `metadata.alternates`, sitemaps y enlaces dentro de PDFs/mensajes del bot se pasan por él (~74 enlaces + ~30 llamadas de navegación hoy).
- Regla ESLint personalizada: prohíbe literales `href="/…"` y `redirect("/…")` fuera de `tHref`. Test de humo que recorre las rutas públicas y de panel en ambos modos y falla ante cualquier enlace que salga de la ONG.

### 8.4 Slugs
Reglas: `^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$`, sin guiones consecutivos, **lista reservada** (`admin`, `api`, `app`, `www`, `login`, `plataforma`, `_next`, `static`, `public`, `assets`, `auth`, `webhooks`, `cron`, `status`, `soporte`, `miong`, nombres de rutas de plataforma, etc.). Cambiar el slug deja una **redirección permanente** del anterior; un slug liberado no se reasigna por 12 meses.

### 8.5 Sesiones y cookies (riesgo crítico en modo ruta)
- En **dominio propio** cada ONG es un origen distinto: cookies y storage quedan aislados por el navegador.
- En **modo ruta** todas las ONG comparten el origen `www.miong.com.ar`: cookies, `localStorage` y XSS serían compartidos. Mitigaciones obligatorias: (a) nombre de cookie por ONG `sb-<tenant_short>-auth-token` y atributo `Path=/<slug>`; (b) el cliente Supabase usa `storageKey` por ONG; (c) CSP estricta sin `unsafe-inline` donde sea posible; (d) ningún HTML provisto por el usuario/ONG se renderiza sin sanitizar; (e) token de sesión `HttpOnly; Secure; SameSite=Lax`; (f) verificación de coherencia `tenant_id` del JWT vs ONG resuelta en cada request.
- **Se deja asentado:** el modo ruta es intrínsecamente menos aislado que el dominio propio. Recomendación al responsable (§15): ofrecer también `slug.miong.com.ar` (origen propio por ONG) como mejora futura. No se implementa ahora porque D3 no lo incluye.

### 8.6 Dominios propios
- Alta: el superadmin o el Presidente carga el dominio → el sistema lo agrega al proyecto de Vercel por su API, entrega el registro DNS a configurar (CNAME/A) y un TXT de verificación; `verified_at` solo se fija tras verificar. Certificado TLS automático de Vercel.
- Seguridad: nunca activar un dominio sin verificar propiedad (evita secuestro de dominio de terceros); `hostname` único global; no se admite IP ni `localhost` en producción.
- Entornos de desarrollo/preview: dominios `*.localhost` / `x.vercel.app` con ONG de prueba; nunca ONG reales.

---

## 9. Marca y tema por ONG (D6)

### 9.1 Qué es de la ONG y qué es de MiONG
- **De la ONG:** nombre, logo (isotipo y logotipo), colores, favicon, imagen social, textos del sitio (ya editables), textos del bot, textos legales, datos de contacto, documentos (PDF).
- **De MiONG:** marca "MiONG" en login de plataforma, panel superadmin, correos de sistema ("Gestionado con MiONG" opcional en el pie), `miong.com.ar`. Logos fuente: `MiONG-isotipo-transparente.png`, `MiONG-logo-512.png`, `MiONG-logo-texto-transparente.png` (entregados por el responsable en `~/Desktop/MiONG-logo/`; **solicitar versión SVG vectorial** para uso final). Colores de marca MiONG: gradiente azul petróleo → verde (`#0F6E80`→`#0A8A66`), verde de acento `#12B981`, tinta `#0B2F3B`; fuente de la marca en el logotipo: sans geométrica (peso fino "Mi" + negrita "ONG").

### 9.2 Tokens
- Hoy: `--color-pub-*` y alias `--color-m-*` en `globals.css`. Pasan a **variables CSS inyectadas por request** en un `<style>` del layout raíz de la ONG, a partir de `tenant_branding`. Los valores por defecto (los de The Green God) quedan como la configuración de la ONG n.º 1.
- Validación al guardar (servidor): formato hex; **contraste WCAG**: `on-night/night` ≥ 4.5:1, `primary` con texto blanco ≥ 4.5:1, `accent` sobre `night` ≥ 4.5:1 para texto grande; si falla, se rechaza con mensaje y se ofrece corrección automática. Derivación asistida de la paleta completa a partir de 1–2 colores base.
- Tipografías: fijas de la plataforma (Bricolage Grotesque + Public Sans); no son configurables en esta etapa.
- El `splash-screen`, `brand-mark`, `core-mark`, `site-header/footer`, `chat-widget`, metadatos (`title`, `description`, `og:*`, `icons`, `manifest`) y `lang` leen la marca de la ONG; **ningún literal "The Green God"** debe quedar en `src/` fuera de fixtures de tests (test que lo verifica).

### 9.3 Textos y documentos
- `bot/copy.ts`, `publico/chat-script.ts`, `publico/guias.ts`, textos legales: reemplazar el nombre por `{{ong.name}}` y datos de contacto/responsable del tratamiento por campos de la ONG. Textos legales: plantilla base de MiONG + campos de la ONG; **la revisión legal de la plantilla es un entregable externo** (§15).
- PDF (`declaracion-pdf.ts`, `ticket-pdf.ts`, `logo-data.ts`): logo, nombre, CUIT, domicilio y leyendas desde la ONG. Test que genera PDF de dos ONG y verifica que no se mezclan.
- Contenido por defecto al crear una ONG: copia de la plantilla base (sin datos de The Green God).

---

## 10. Integraciones por ONG (D5), bot y crons

### 10.1 Credenciales
- `tenant_integrations.secrets_encrypted`: **AES-256-GCM a nivel de aplicación** (decidido en Fase 0, S3; Vault queda como opción futura). AAD = `"<tenant_id>|<provider>"` (un secreto copiado a otra ONG no descifra). Formato en `bytea`: `iv(12) | tag(16) | ciphertext`. Claves `INTEGRATIONS_KEK_<n>` en variables de entorno de plataforma; `key_version` por fila indica cuál usar; rotar = re-cifrar con la versión nueva. Nunca se devuelven al navegador ni se loguean; la UI muestra solo "conectado/desconectado" y los últimos 4 caracteres.
- Solo el rol de plataforma lee `secrets_encrypted`. La ONG las carga desde Ajustes (formulario) y el servidor las descifra únicamente en el momento de usarlas.

### 10.2 Webhook de Meta
- Un endpoint por ONG: `POST/GET /api/webhooks/meta/[webhookKey]`. `webhookKey` aleatorio y opaco (no es secreto de firma, solo enruta). El servidor obtiene la ONG y **su** `app_secret` y `verify_token`.
- Verificación de firma `x-hub-signature-256` con el secreto de **esa** ONG (comparación en tiempo constante). Además, el `page_id`/`phone_number_id` del payload debe coincidir con los `public_identifiers` de esa ONG; si no coincide → se descarta y registra (alerta), **sin** procesar.
- Responde siempre 200 salvo firma inválida (comportamiento actual). Idempotencia por `(tenant_id, channel, external_id)`.
- Modelo de app de Meta: cada ONG puede usar **su propia app** (D5) o una app compartida de MiONG con tokens por ONG; el esquema soporta ambos porque secretos y `webhookKey` son por ONG. Cuál ofrecer comercialmente es una decisión pendiente (§15).

### 10.3 Bot (`src/lib/bot/*`)
- Todo el estado (`bot_state`, conversaciones, mensajes, horarios de atención, textos) ya es por ONG por las tablas. El runner recibe `tenant` explícito; el NLU (Claude vía AI Gateway) usa la clave de **plataforma** y **mide consumo por ONG** (`tenant_usage_daily`) para límites/cobro. Prompts incluyen nombre y reglas de la ONG; **ninguna** conversación de una ONG entra en el contexto de otra.
- Variables de entorno de Meta por instalación **desaparecen**; quedan `INTEGRATIONS_KEK`, `AI_GATEWAY_API_KEY`, `CRON_SECRET`, `RATE_LIMIT_PEPPER` (plataforma).

### 10.4 Crons
- Los 3 crons existentes pasan a **fan-out**: la ruta de plataforma lista ONG `active` y procesa cada una con su `getTenantDb`, **aisladas entre sí** (try/catch por ONG, límites de tiempo por ONG, sin que una falla frene a las demás), con trabajo idempotente (los "UPDATE condicional que reclama" actuales se conservan filtrando por `tenant_id`).
- `instagram-sync` (cada minuto) escala con la cantidad de ONG: usar cola/lotes y backoff; documentar el límite de ONG por minuto antes de rediseñar (decisión del ejecutor con medición).
- `isCronAuthorized` sigue con `CRON_SECRET` de plataforma. Suspender una ONG la excluye de todos los crons.

### 10.5 Mercado Pago (futuro)
Solo se reserva `provider = 'mercadopago'` en `tenant_integrations` y el mismo patrón de webhook por ONG. No se implementa pago en esta spec.

---

## 11. Plataforma MiONG (D7)

### 11.1 Superficie
Aplicación de plataforma dentro del mismo proyecto Next.js, en el host de plataforma (a definir), accesible solo a `platform_admins` con MFA.
- **ONG:** listado, alta (wizard: nombre, slug, dominio, Presidente inicial, marca, plan), estado, suspender/reactivar, cancelar (inicia retención y purga), exportar datos, ver uso.
- **Aprovisionamiento** (transaccional e idempotente, con compensaciones): crear `tenants` + `tenant_branding` + `tenant_limits` + `tenant_counters` + `business_settings` por defecto + Presidente inicial (invitación §7.3) + `tenant_domains`. Si un paso falla, la ONG queda `provisioning` y es reintentable.
- **Soporte:** acceso temporal de solo lectura con motivo (§7.4).
- **Auditoría:** `platform_audit_log` solo-agregar (sin `update/delete`), con actor, ONG, acción, motivo, IP, fecha.

### 11.2 Planes y límites (modelo, sin cobro)
`plans` (nombre, cupos) y `tenant_limits` (usuarios staff, socios activos, mensajes/mes, llamadas NLU/mes, almacenamiento). Los límites se **aplican** (bloqueo suave con aviso y bloqueo duro configurable), con test. Qué cobrar y a través de quién queda pendiente (§15).

### 11.3 Suspensión y baja
- **Suspender:** `tenants.status = 'suspended'` → `current_tenant_id()` devuelve `null` (§6.1): ni el panel ni el servidor ni los crons ni los webhooks operan; el sitio público muestra una página de "servicio no disponible" genérica con la marca de la ONG.
- **Cancelar/purgar:** período de retención configurable (por defecto 90 días, a confirmar con asesoría legal); luego borrado **verificable** de todas las filas, archivos (prefijo `<tenant_id>/`) y secretos de la ONG, con constancia en `platform_audit_log`. Exportación previa (ZIP: CSV por tabla + archivos) disponible para la ONG.
- **Derechos de las personas (Ley 25.326):** acceso, rectificación, supresión de un socio/paciente: ya existe `/eliminar-datos`; pasa a operar por ONG.

### 11.4 Observabilidad
Logs estructurados con `tenant_id` y **sin PII ni datos de salud**. Métricas por ONG (errores, latencia, uso). Alertas de plataforma: webhook rechazado por `page_id` ajeno, intento de acceso cruzado (JWT de A en ONG B), fallo de verificación de firma repetido, límite alcanzado.

---

## 12. Plan de tests de aislamiento (entregable de primera clase)

Principio: **el aislamiento se prueba contra la base real (Postgres/Supabase local), no contra mocks**. Los tests unitarios con mocks no demuestran nada sobre RLS.

### 12.1 Infraestructura
- `supabase init` + `supabase/config.toml`; la suite corre contra **Supabase local** (CLI/Docker) en CI y localmente. Migraciones aplicadas desde cero en cada corrida.
- Fixture `seedTenants()` crea **3 ONG** (A, B, C; C suspendida) con datos sembrados en **todas** las tablas (generados a partir del catálogo de tablas, no a mano), un usuario por rol (presidente, administracion, tesoreria, medico, paciente) en cada una, el superadmin y archivos en storage.
- Helpers `asUser(tenant, role)`, `asAnon()`, `asTenantService(tenant)`, `asPlatform()` que obtienen un JWT real y ejecutan consultas reales.
- Tests de pgTAP para propiedades de esquema + vitest para lo demás.

### 12.2 Guardia de completitud (falla ante lo nuevo)
Test que **consulta el catálogo** y falla si:
- existe una tabla en `public` sin columna `tenant_id`, sin RLS `enabled`+`forced`, o sin política restrictiva `tenant_isolation` (lista de excepciones explícita y mínima: tablas de plataforma);
- existe una política permisiva con `using (true)`/sin condición de ONG sobre tabla de tenant;
- existe una función `security definer` sin `search_path` fijo, con parámetro `tenant_id`, o que no verifique la ONG;
- existe un bucket sin política por prefijo de ONG;
- `anon`/`public` tienen algún privilegio sobre objetos de `public`.

### 12.3 Matriz generada tabla × comando × rol
Para **cada tabla** × {select, insert, update, delete} × {presidente, administracion, tesoreria, medico, paciente, anon, tenant_service, platform_admin}:
- Dentro de la propia ONG: resultado igual a la matriz de permisos esperada (`permissions.ts`).
- Contra filas de **otra ONG** (A→B y B→A, y hacia C suspendida): 0 filas leídas, 0 filas afectadas, o error de política — **siempre**. Incluye `insert` con `tenant_id` ajeno (debe fallar), `update` que intente mover `tenant_id` (debe fallar) y `select` con filtros que intenten ampliar (`or=`, `tenant_id=eq.B`).
- Claves foráneas: crear fila de A que referencie fila de B → error (FK compuesta). Test que enumera todas las FK de tenant y exige que sean compuestas.
- Unicidad: el mismo DNI/slug/nombre en A y B coexisten; duplicado dentro de A falla.
- Numeración (`ticket_number`): cada ONG arranca de 1, sin saltos ni colisiones, con concurrencia (N procesos en paralelo por ONG).

### 12.4 Funciones, RPC y triggers
- Cada RPC (`advance_case`, `create_case`, `requeue_reminders`, `lead_drawer`, `finance_*`, `next_ticket_number`) llamado como usuario de A pasando **ids de B** → falla/vacío. Ninguna acepta `tenant_id`.
- Triggers (`guard_last_presidente`, `guard_medico_*`, `finance_movements_immutable`, `forbid_tenant_change`) probados por ONG: el "último presidente" se evalúa por ONG.
- Función de rol: un usuario de A con `profiles.tenant_id` alterado por error de datos **no** gana acceso (doble verificación).

### 12.5 Capa de aplicación (IDOR)
- Para **cada server action y route handler** (inventario generado automáticamente): sesión de A + id de recurso de B → respuesta 404/403 y **sin efecto lateral** (verificar B intacto). Fuzz con ids aleatorios y ids válidos de otra ONG.
- Header/body/query con `tenant_id`/`x-tenant-id`/`slug` falsos → ignorados.
- Test de la lista blanca de `createAdminClient` (§6.3) y de que no hay `.from(...)` sobre tablas de tenant con el cliente de plataforma fuera de ella.
- Si se adopta el **plan B** de §6.3: tests adicionales que ejecutan cada acción con un `getTenantDb` instrumentado y verifican que **toda** consulta emitida incluye el filtro de ONG.

### 12.6 Ruteo, sesión y cookies
- Host spoofing (`Host`, `X-Forwarded-Host`, `Forwarded`), host desconocido → 404; dominio no verificado → no resuelve.
- Slug reservado/colisión/redirección por cambio de slug.
- Sesión de A (cookie/JWT) presentada en B (dominio y ruta) → 401 y limpieza de sesión.
- Modo ruta: cookies con nombre y `Path` por ONG; una ONG no puede leer ni pisar la cookie de otra (test de navegador con Playwright).
- `tHref`: recorrido de todas las páginas en ambos modos; ningún enlace sale del ámbito de la ONG.

### 12.7 Webhooks, crons, storage, cachés
- Webhook: payload con `page_id` de B enviado a la URL de A → descartado y alertado; firma de A no valida sobre B; `webhookKey` inexistente → 404; replay → idempotente.
- Crons: una ONG que falla/lenta/suspendida no afecta a las demás; doble ejecución simultánea no duplica envíos (por ONG).
- Storage: A no lista/lee/escribe/borra prefijo de B (con sesión, con URL firmada de A, con rutas `../`); URL firmadas vencen.
- Cachés: dos requests alternados A/B/A/B a la misma ruta pública nunca mezclan contenido (nombre, colores, textos, imágenes); test que falla ante `cache`/`use cache`/`unstable_cache` sin `tenant_id` en la clave.
- PDF y correos de dos ONG: sin mezcla de marca ni datos.

### 12.8 Concurrencia, rendimiento y regresión
- Carga con N ONG × M usuarios: `EXPLAIN` de las consultas calientes usan índices `(tenant_id, …)`; presupuesto de latencia p95 definido por el ejecutor sobre la línea base actual.
- La suite completa actual (1145 tests) debe seguir verde; los tests con mocks de Supabase se adaptan a `tenant`.

### 12.9 Reglas de ejecución
- **Línea roja:** si la suite de aislamiento está roja, **no se avanza de fase** ni se mergea nada. CI la ejecuta en cada PR.
- Todo bug de aislamiento encontrado agrega un test que lo habría detectado.
- Antes del primer cliente externo: **revisión adversarial independiente** (otra persona/modelo que intente romper el aislamiento con el catálogo y los tests como guía) y prueba de penetración manual de §12.5–12.7.

---

## 13. Fases de entrega

Cada fase termina con **criterios de salida verificables** y con la suite de aislamiento verde. The Green God sigue operando en producción en todo momento.

### Fase 0 — Preparación y spikes
Entregables: (1) commit/PR del trabajo móvil pendiente; (2) `supabase init`, base local, **migraciones 0001–0025 aplicando limpias en una base vacía** y `database.types.ts` regenerado; (3) esqueleto de la suite de aislamiento con la guardia de completitud (§12.2) ejecutándose y mostrando lo que falta; (4) **spikes con conclusión escrita**: emisión de JWT con rol `tenant_service` y PostgREST (§6.3); Custom Access Token Hook para el claim `tenant_id`; cifrado (AES-GCM app-level vs Vault); API de dominios de Vercel; cookies `Path` por ONG con `@supabase/ssr`; comportamiento de `proxy` + rewrites en Next 16 (leer `node_modules/next/dist/docs/`).
Salida: informe de spikes con decisión de plan A/B de §6.3; migraciones validadas; CI corriendo la guardia.

### Fase 1 — Núcleo de tenancy en la base
`tenants`, `tenant_domains` (mínimo), `tenant_counters`; `tenant_id` en todas las tablas con expandir/contraer (§14); FK compuestas; unicidades por ONG; `current_tenant_id()`, políticas restrictivas, funciones de rol y RPC reescritos; storage por prefijo; `anon` revocado. The Green God = tenant 1 con una sola fila en `tenants` y `tenant_id` rellenado.
Salida: suite §12.1–12.4 completa y verde; app actual funcionando sin cambios visibles (en esta fase el tenant se resuelve fijo a la ONG n.º 1); backups y plan de reversa probados.

### Fase 2 — Identidad por ONG
`tenant_users`, alias sintético, login por ONG (el claim ya viaja en `app_metadata`: sin hook), invitaciones y recuperación propias (con proveedor de correo), throttling, migración de los usuarios existentes de TGG (alias + `tenant_users`), `ajustes/roles` actualizado, superadmin base con MFA.
Salida: tests de §12.5 (auth), anti-enumeración, "último presidente" por ONG; los usuarios de TGG inician sesión igual que antes (mismo email y contraseña).

### Fase 3 — Resolución de ONG, ruteo y acceso server-side
`proxy` global por `Host`, `getTenant()` firmado, dominios propios y subdominios (alta/verificación/Vercel), `getTenantDb` (planes A y B tras la misma interfaz) reemplazando `createAdminClient` en los ~12 archivos, lint de lista blanca, auditoría de cachés.
Salida: suite §12.5–12.7 completa y verde; TGG sirve desde su dominio actual y también por ruta `miong.com.ar/<slug>` en staging.

### Fase 4 — Marca, tema y documentos
`tenant_branding`, variables CSS inyectadas, validación de contraste, eliminación de literales "The Green God", textos del bot/legales/guías parametrizados, PDF por ONG, favicon/OG por ONG, marca MiONG en superficies de plataforma, tablero de edición de marca en Ajustes.
Salida: test de cero literales; test de PDF/correos/caché sin mezcla; revisión visual con ≥ 2 ONG de prueba de paletas distintas.

### Fase 5 — Integraciones, bot y crons por ONG
`tenant_integrations` cifradas, UI de conexión, webhook por `webhookKey`, bot y NLU con medición por ONG, crons fan-out aislados, límites de uso.
Salida: §12.7 (webhooks/crons) verde; TGG migrada a su integración en `tenant_integrations` sin cortar mensajes (conmutación con verificación); variables de entorno por-instalación retiradas.

### Fase 6 — Plataforma
Panel superadmin, aprovisionamiento transaccional, planes/límites aplicados, suspensión/reactivación, retención/purga/exportación, auditoría, alertas, soporte con acceso temporal.
Salida: alta de una ONG de punta a punta en minutos y sin intervención manual en la base; suspender corta todo; purga verificable.

### Fase 7 — Endurecimiento y salida
Revisión adversarial independiente, pentest manual, pruebas de carga con N ONG, runbooks (incidente de aislamiento, restauración por ONG, rotación de claves), documentación legal (encargado del tratamiento/DPA, registro de bases), **piloto con una segunda ONG real**.
Salida: cero hallazgos críticos/altos abiertos; checklist de salida a producción aprobado por el responsable.

---

## 14. Migración de The Green God (D8): expandir y contraer

Principios: **ensayar primero** (copia/branch de la base), **reversible en cada paso**, sin ventana de mantenimiento larga, con verificación por conteos y hashes.

1. **Respaldo** completo (Database + Storage) y ensayo del procedimiento completo sobre una copia.
2. **Expandir:** crear `tenants` (fila TGG con `id` fijo conocido) y `tenant_domains` (dominio actual de TGG). Agregar `tenant_id` **nullable** a cada tabla.
3. **Backfill** por lotes: `update … set tenant_id = <TGG>` (en transacciones chicas, sin bloquear escrituras largas). Mover archivos de storage a `<TGG>/…` y actualizar las rutas guardadas; verificar conteo y hash.
4. **Doble escritura temporal:** trigger `set_tenant_default` que completa `tenant_id` en inserts mientras la app vieja siga activa.
5. **Contraer:** `NOT NULL`, FK compuestas, unicidades por ONG, índices; recién entonces crear las políticas restrictivas y reescribir funciones; **luego** retirar las políticas viejas problemáticas. Cada paso con su script de reversa probado.
6. **Verificación:** conteos por tabla antes/después; consultas de integridad (huérfanos, FK cruzadas = 0); pruebas funcionales de TGG (agenda, bandeja, expedientes, finanzas, dispensario, sitio público, bot); suite de aislamiento verde.
7. **Despliegue de la app** versión por versión (cada fase es desplegable sola; la app de la fase N funciona con la base de la fase N).
8. **Usuarios de TGG:** se les crea alias + `tenant_users` sin cambiar su email ni contraseña (se re-emite el usuario de Auth preservando hash cuando el proveedor lo permite; si no, flujo de "fijá tu contraseña" con aviso previo). Decisión del ejecutor tras el spike; se comunica al cliente.
9. **Cutover de integraciones:** mover credenciales Meta de variables de entorno a `tenant_integrations`; registrar la nueva URL de webhook por `webhookKey` y conmutar con ambas activas un tiempo; retirar la vieja cuando se confirme tráfico.

*(Fase 1)* Reversa por migración y respaldo/restauración: `docs/runbooks/tenancy-rollback.md` (ensayados con datos). Verificación de integridad: `scripts/verify-tenant-migration.sql`.

---

## 15. Decisiones pendientes del responsable del producto

No bloquean las Fases 0–1; sí las indicadas.

| # | Pregunta | Bloquea |
|---|---|---|
| P1 | **Cobro a las ONG:** proveedor (¿Mercado Pago suscripciones?), planes, precios, ¿prueba gratuita? | Fase 6 (cobro) |
| P2 | **Correo transaccional:** proveedor (p. ej. Resend/SES) y dominio de envío para invitaciones/recuperación | Fase 2 |
| P3 | **Dominios de plataforma:** panel superadmin (`app.miong.com.ar`), marketing (`www`), ¿se contrata `miong.com.ar` y su DNS ya? | Fase 3 |
| P4 | **App de Meta:** ¿cada ONG con su propia app (D5 literal) o app compartida de MiONG con tokens por ONG? Afecta soporte y revisión de Meta | Fase 5 |
| P5 | ~~Plan B de §6.3~~ **Cerrada** (§20 Q-B): el filtro server-side por ONG es obligatorio. | — |
| P6 | **Revisión legal:** plantilla de términos/privacidad/consentimientos y contrato de encargo del tratamiento (MiONG como encargado, ONG como responsable); retención de 90 días a confirmar | Fase 4 y 7 |
| P7 | **Modo ruta vs subdominio:** ¿sumar `slug.miong.com.ar` para dar origen propio a las ONG sin dominio? (recomendado) | Fase 3 |
| P8 | **Logos MiONG:** versión SVG vectorial del isotipo y logotipo | Fase 4 |
| P9 | **Residencia de datos / plan de Supabase:** región, tamaño de pool de conexiones y límites con N ONG en un solo proyecto | Fase 1 y 7 |
| P10 | **Soporte:** política de acceso de soporte a datos de una ONG (por defecto: solo con habilitación de la ONG) | Fase 6 |

---

## 16. Riesgos principales

| Riesgo | Mitigación |
|---|---|
| Fuga entre ONG por una tabla/función/ruta olvidada | Guardia de completitud (§12.2) que rompe CI; RLS forzada y restrictiva; FK compuestas; lint de `service_role`. |
| Fuga server-side por `service_role` | Reemplazo por cliente atado a la ONG (§6.3), lista blanca, tests de IDOR. |
| Cookies/XSS compartidos en modo ruta | §8.5: cookie y storage por ONG, CSP, sanitización; recomendación P7. |
| Migración de TGG con pérdida/corte | Expandir/contraer, ensayo, reversa por paso, verificación por hash (§14). |
| Caché sirviendo contenido de otra ONG | §6.5: dinámico por ONG, claves con `tenant_id`, test de alternancia. |
| Rendimiento (RLS, N ONG en un proyecto) | `(select current_tenant_id())`, índices con `tenant_id` al frente, pruebas de carga, límites por ONG. |
| `instagram-sync` por minuto × N ONG | Lotes/cola, backoff, medición, límite documentado. |
| Complejidad de identidad por ONG (alias, recuperación propia) | Spike previo, flujo mínimo y probado, anti-enumeración, proveedor de correo definido (P2). |
| Datos de salud en logs/errores | Logging estructurado sin PII; test que escanea logs de la suite. |
| Dependencia de un proyecto Supabase único | Backups, runbook de restauración por ONG, exportación por ONG, plan de escala. |

---

## 17. Qué queda a criterio del ejecutor

- Estructura exacta de carpetas del segmento de ONG en `app/` según lo que permita Next 16 (verificar en `node_modules/next/dist/docs/`).
- Implementación del generador de migraciones por tabla y de la fixture `seedTenants()`.
- Elección final cifrado app-level vs Vault, y estrategia de cola/lotes de crons, **con medición** y dejando constancia.
- Nombres de funciones/archivos internos, siempre que respeten los contratos de §6.
- Presupuestos de rendimiento sobre la línea base real.
- Cómo preservar contraseñas de TGG en la migración de usuarios (§14.8) según lo que permita Supabase.

## 18. Reglas de trabajo para quien ejecute esta spec

1. Una fase por vez; no empezar la siguiente sin los criterios de salida y la suite de aislamiento en verde.
2. Test primero para todo lo de seguridad (TDD estricto en §12).
3. Commits pequeños, cada uno con la suite verde; PR por fase.
4. **Nunca** operar contra la base de producción sin ensayo previo y respaldo; usar branch/copia de Supabase.
5. Ante duda de aislamiento, **cerrar** (denegar) y preguntar; jamás abrir "temporalmente".
6. Todo texto visible nuevo en español rioplatense (es-AR), con la voz de marca de la ONG (parametrizada).
7. Reportar al responsable al cierre de cada fase: qué se hizo, qué mide la suite, qué decisiones pendientes se desbloquean.

---

## 19. Resultado de la revisión del constructor (decisiones tomadas)

Marcadas **[call del autor]**: las tomó quien redactó la spec, sin confirmación del responsable; se pueden corregir.

- **Login por ruta y cookies [call del autor]:** el login de cada ONG vive en `/<slug>/login` (modo ruta) o `/login` (dominio propio). Si el spike de Fase 0 muestra que `Path=/<slug>` choca con `@supabase/ssr` o con los server actions, se usa `Path=/` con **nombre de cookie único por ONG** (`sb-<tenant_short>-auth-token`); la coherencia `tenant_id` del JWT vs ONG resuelta (§8.5.f) sigue siendo el control de fondo. El superadmin entra solo por el host de plataforma, con su propia cookie.
- **Integraciones [call del autor]:** `tenant_integrations` guarda `app_id`, `app_secret` y tokens **por fila**, así soporta app propia por ONG o app compartida desde la Fase 1, sin cambios de esquema (P4 queda como decisión comercial).
- **CI [call del autor]:** hoy **no existe CI** (no hay `.github/workflows`). Crear el pipeline (GitHub Actions con Supabase local en Docker, suite de aislamiento obligatoria por PR) es entregable de **Fase 0**.
- **Dominio de TGG:** hoy `SITE_URL` por defecto es `the-green-god.vercel.app`. Ver pregunta abierta Q-A.
- **Auditoría y purga [call del autor]:** `platform_audit_log` conserva solo metadatos (actor, ONG id, acción, fecha), **sin datos personales ni de salud**; sobrevive a la purga de la ONG (es evidencia de que se purgó). La retención del log la fija el asesor legal (P6).
- **Custom Access Token Hook y plan de Supabase:** verificar en el spike de Fase 0 si exige plan Pro; si es así, el plan Pro es prerrequisito (P9).

## 20. Respuestas del responsable (2026-12-03) — cierran las preguntas abiertas

| # | Decisión |
|---|---|
| Q-A | **TGG ya tiene dominio propio habilitado.** Solo falta modificar su zona DNS; eso se hace **después y queda fuera de esta jornada de trabajo**. TGG se trata como ONG con dominio propio (no queda en modo ruta). El ejecutor no toca DNS. |
| Q-B | **El servidor filtra SÍ O SÍ por ONG, de forma completamente aislada y blindada.** El aislamiento server-side es obligatorio en cualquier plan: si el plan A (JWT con rol `tenant_service`) no es viable, se aplica el plan B **como requisito, no como excepción** (envoltorio `getTenantDb()` que inyecta el filtro de ONG en toda lectura/escritura, cliente crudo prohibido, tests de §12.5 con instrumentación). No hay camino sin filtro por ONG. P5 queda cerrada. |
| Q-C | **Contraseñas de TGG:** se acepta recrear los usuarios (restablecimiento forzado con aviso previo). Ya no es criterio de salida de Fase 2 conservar la contraseña. P2 (correo transaccional) debe estar resuelto antes del cutover de usuarios. |

---

## 21. Resoluciones de las decisiones pendientes (2026-12-03)

| # | Decisión del responsable | Efecto en la spec |
|---|---|---|
| P1 | **Cobro por plan/abono mensual.** Más adelante se diseña la web institucional `miong.com.ar`. | Fase 6 modela planes mensuales y estado de suscripción en `plans`/`tenants`. El proveedor de cobro (¿Mercado Pago suscripciones?) se elige al diseñar el abono. Mientras tanto: alta manual y límites aplicados. La web institucional es un proyecto aparte (fuera de esta spec). |
| P2 | **Resend con SMTP personalizado.** | Correos de invitación/recuperación (§7.3) por Resend. Requiere verificar el dominio de envío (SPF, DKIM, DMARC) antes de migrar usuarios (Fase 2). Plantilla con marca de la ONG; remitente a definir por ONG (con dominio propio verificado) o genérico MiONG. |
| P3 | **"La alternativa más privada"** — **[call del autor, confirmar]:** el panel de superadmin vive en un host **separado, no enlazado desde ningún sitio público**, sin indexar (`noindex`, `X-Robots-Tag`), con MFA obligatorio y, si es viable, lista de IP permitidas; el marketing (`www.miong.com.ar`) no expone ninguna ruta del panel. Los nombres exactos de host los elige el ejecutor. | §7.4 y §8.1. |
| P4 | **Cada ONG con su propia app de Meta y su propia configuración.** | Cada ONG carga `app_id`, `app_secret`, `verify_token` y tokens propios en `tenant_integrations`. Se documenta el procedimiento paso a paso para que la ONG cree su app y la revisión de Meta. Soporte de MiONG guía el alta. |
| P6 | **Revisión legal a fondo** | Ver §22: lista completa de temas legales para el asesor. Entregable externo; **bloquea el primer cliente externo**. |
| P7 | **Subdominio por ONG.** | `slug.miong.com.ar` es la identificación por defecto de las ONG sin dominio propio. **[call del autor, confirmar]:** reemplaza al modo ruta `miong.com.ar/[slug]` de D3, porque da origen propio por ONG (cookies, storage y XSS aislados por el navegador) y elimina `tHref()` y los riesgos de §8.5. Si se confirma: §8.3 (`tHref`) y §8.5 quedan sin efecto salvo la verificación de coherencia de tenant; el proxy resuelve por `Host`. Requiere DNS comodín `*.miong.com.ar` y certificado comodín (en Vercel, con nameservers de Vercel). Slugs reservados y cambios de slug siguen según §8.4. |
| P8 | **Isotipo y logotipo vectoriales** (SVG). | Entregable del responsable antes de la Fase 4. |
| P9 | **Supabase en plan Free inicialmente; pasa a Pro si escala.** | Ver riesgos abajo. |
| P10 | **Soporte: solo con habilitación de la ONG.** | §7.4: sin habilitación vigente (con vencimiento) el soporte no puede acceder a datos de la ONG. |

### Riesgos del plan Free de Supabase (el ejecutor debe verificarlos con la documentación vigente)
El plan gratuito suele no incluir copias de seguridad diarias ni recuperación a un punto en el tiempo, tiene tope de base de datos y almacenamiento bajos, pausa proyectos inactivos y ofrece soporte limitado. Esta plataforma guarda **datos de salud** y la spec exige respaldo y restauración por ONG (§14, §16). Por eso:
- **Puerta de salida:** antes de la primera ONG externa con datos reales (y recomendado antes de migrar TGG a producción multi-tenant), el proyecto debe estar en un plan con **respaldos automáticos**.
- Mientras siga en Free: respaldo propio programado (`pg_dump` + copia de storage) a un destino externo cifrado, con restauración ensayada.
- Fase 0 verifica en Free: disponibilidad del *Custom Access Token Hook*, límites de conexiones, tamaño, comportamiento de pausa (los crons por minuto la evitan) y cuota de storage.

## 22. Checklist legal para el asesor (P6) — no omitir ninguno
Lista de temas a revisar con un abogado especializado (Argentina). Está redactada por el autor de la spec, **no es asesoramiento legal**; cada norma debe confirmarse con el profesional.

**A. Datos personales y de salud**
1. Ley 25.326 (datos personales): los de salud son **datos sensibles**; consentimiento expreso, finalidad, calidad, seguridad, confidencialidad, derechos de acceso/rectificación/supresión.
2. **Roles:** cada ONG = *responsable del tratamiento*; MiONG = *encargado* (contrato de encargo/DPA por ONG, con subencargados listados).
3. **Registro de bases de datos** ante la AAIP: quién inscribe (cada ONG como responsable; MiONG como proveedor).
4. **Transferencia internacional:** los datos se alojan en proveedores en el exterior (Supabase, Vercel, Resend, Meta, Mercado Pago, proveedor de IA vía AI Gateway). Verificar el régimen de transferencias y las cláusulas modelo vigentes, y si hace falta consentimiento adicional.
5. **Medidas de seguridad** exigibles y **notificación de incidentes** (plazos, a quién, contenido), y su runbook (Fase 7).
6. **Retención y supresión:** plazos por tipo de dato (historia clínica, dispensas, finanzas), conflicto entre supresión y conservación obligatoria, retención de 90 días tras baja de una ONG, retención del log de auditoría.
7. **Menores de edad y representantes**, si el producto los admite.

**B. Dominio cannábico y de salud**
8. Ley 27.350 y su reglamentación (REPROCANN): qué puede hacer la ONG, qué datos puede tratar y compartir, y **responsabilidad de MiONG** al ser un proveedor de software para el rubro.
9. Régimen de **historia clínica y derechos del paciente** (Ley 26.529): custodia, conservación, acceso del paciente; aplicación a los expedientes.
10. Ejercicio profesional y matrícula de los médicos (datos mostrados en el sitio público, REFEPS).
11. Dispensas/stock de cultivo: normativa de cultivo solidario y trazabilidad.

**C. Contratos y consentimientos**
12. **Términos y condiciones de MiONG con la ONG** (licencia SaaS, abono mensual, suspensión por falta de pago, baja, exportación de datos, límite de responsabilidad, niveles de servicio, jurisdicción).
13. **Términos y política de privacidad** de cada ONG (plantilla base editable) y consentimientos (reserva de turnos, asociación, bot de WhatsApp).
14. **Firma de la declaración** de la asociación (firma electrónica vs. digital; validez y prueba): revisar el flujo de firma por enlace.
15. **Bot y comunicaciones:** consentimiento para mensajería (WhatsApp/Instagram), opt-out, uso de IA para interpretar mensajes (informar al usuario), tratamiento de conversaciones.

**D. Plataformas y terceros**
16. **Políticas de Meta/WhatsApp** sobre contenido relacionado con cannabis y salud: riesgo de suspensión de la cuenta o app de una ONG; revisión de la app de Meta por ONG (P4).
17. Términos de Supabase, Vercel, Resend y Mercado Pago como subencargados; DPA de cada uno.
18. **Mercado Pago/cobros:** términos para suscripciones y tratamiento de datos de pago (la ONG no debe guardar datos de tarjeta).

**E. Comercial e impositivo de MiONG**
19. Forma societaria de MiONG, inscripción fiscal y **facturación** de los abonos.
20. Defensa del consumidor y **botón de baja** (si aplica a las ONG como clientes), y publicidad/marketing en la web institucional.
21. Propiedad intelectual: marca **MiONG** (registro en INPI), logos, licencia de uso de la marca y logos de cada ONG, contenido que sube cada ONG.
22. Responsabilidad por contenido que publica cada ONG en su sitio.

## 23. Estado de las decisiones pendientes
**Fase 1 terminada (2026-12-03):** migraciones 0026–0033, suite de aislamiento verde, reversa y respaldos ensayados; informe en `docs/superpowers/spikes/FASE-1-INFORME.md`. Pendiente de revisión del responsable.

Cerradas: P1–P10; P3 y P7 confirmadas el 2026-12-03. Abiertas para el responsable: elegir el proveedor de cobro (P1) al diseñar el abono; definir un asesor legal y los entregables de §22.

## 24. Decisiones y estado tras la Fase 4

**Fase 4 terminada (2026-12-04, en local):** migraciones 0043–0045, marca, tema y documentos por ONG; informe de salida en `docs/superpowers/spikes/FASE-4-INFORME.md`. Lo que sigue describe en qué se apartó la implementación del diseño de §9 y qué queda; el resto de la spec no cambia.

**Qué cambió respecto del diseño**

- **Dónde vive la marca:** en la tabla `tenant_branding` (migración 0044), relación 1:1 con la ONG (`tenant_id` como clave), no en columnas de `tenants`. Guarda `display_name` (≤ 80), `tagline` (≤ 160), 11 colores (CHECK de formato hexadecimal) y 4 rutas de imagen (CHECK: dentro de `<tenant_id>/brand/`). Escribe solo el Presidente de la ONG (permiso `marca`); `tenant_service` la lee y escribe por la migración 0045. Sin fila, la ONG usa `BASE_PALETTE` y `tenants.name`; **la creación automática de la fila al dar de alta una ONG es de la F6**.
- **Logos: PNG, WebP o JPEG, nunca SVG** (riesgo de XSS en un bucket público), hasta 512 KB, con tope de 4096 px de lado y 4 megapíxeles (un PNG con una cabecera de 30000×30000 cabe en 512 KB y agota la memoria al incrustarlo en un PDF). El tipo se decide por la firma de bytes, no por el nombre ni el tipo declarado. El WebP se muestra en la web y los correos pero **no se incrusta en los PDF** (limitación de `pdf-lib`): el PDF sale sin logo. Esto aplica a las ONG; el SVG vectorial de MiONG (P8) sigue pendiente y mientras tanto se usan PNG provisorios.
- **Contraste:** al guardar, la action devuelve una **sugerencia de corrección** (`fixPalette` oscurece `primary` contra blanco fijo) que el usuario aplica con un botón, no se corrige sola; y `derivePalette` completa los 11 colores desde 1–2 colores base; el editor de Ajustes → Marca avisa en vivo.
- **Placeholder del nombre:** `{{ong.name}}` (y los datos de contacto de la ONG) en bot, chat, guías, portada y legales; un placeholder desconocido queda visible sin lanzar, y `{{` dentro de un valor se neutraliza. El test de cero literales (`no-literals`) vigila `src/`.
- **Todo el servidor por `getTenantDb`:** la migración 0043 sumó los permisos para dispensario, finanzas, expedientes, bandeja y convert, que dejan de usar el cliente de sesión. Quedan solo las RPC con `auth.uid()` en una lista de excepción verificada por AST. Cierra el diferido de la F3.
- **Plan B por defecto, sin cambios:** `TENANT_DB_MODE=filter` en producción hasta verificar HS256 con `tenant_service` en el hospedado; el plan A se prueba en local (`pnpm e2e:f3` corre los dos).
- **Dominios y enlaces:** el filtro de dominios sigue como en la F3 (`lookup` solo resuelve `verified`). Los enlaces del bot salen de `getTenantSiteBase` por ONG y fallan cerrado: la variable `SITE_URL` solo vale para TGG heredada y para dev/test.
- **Límite de cuerpo:** `serverActions.bodySizeLimit` pasó a 12 MB global (riesgo aceptado: lo alcanza solo un Presidente autenticado; el logo se corta a 512 KB dentro de la action).
- **TGG:** sube su logo a mano desde Ajustes → Marca tras el deploy (sin script de carga); hasta entonces se ve con el isotipo neutro.
- **Marca de MiONG:** la plataforma usa su propio CSS fijo (`MIONG_BRAND`), no `tenant_branding`.
- **Fuera de esta fase:** `lang` fijo `es-AR`, `manifest` web (no existe), tipografías fijas de la plataforma.

**Qué sigue**

- **Fase 5** (integraciones, bot y crons por ONG; §10): credenciales de Meta por ONG cifradas, webhook por `webhookKey`, guard del envío legado en `sendReply`, `confirmacion` y el cron de inactividad, crons en fan-out, medición por ONG.
- **Fase 6:** alta de ONG con fila de `tenant_branding` y contenido por defecto sin datos de TGG; `getCaja` con suma en SQL; minors de dominios.
- **Fase 7:** endurecimiento, decodificar logos con `sharp`, un CHECK opcional en la base para caracteres de control en nombre y lema (el filtrado de control y bidi ya está hecho en la action y en cada salida), `allowed_mime_types`/`file_size_limit` por bucket, piloto con una segunda ONG real.
- Externos: revisión legal de la plantilla de textos (P6), SVG de MiONG (P8).

## 25. Decisiones y estado tras la Fase 5

**Fase 5 terminada (2026-12-05, en local):** migraciones 0046 y 0047, integraciones de Meta, bot y crons por ONG; informe de salida en `docs/superpowers/spikes/FASE-5-INFORME.md`. Las migraciones **no están aplicadas** en el hospedado. Lo que sigue describe en qué se apartó la implementación del diseño de §10 y §11 y qué queda; el resto de la spec no cambia.

**Qué cambió respecto del diseño**

- **Dónde viven las credenciales:** tabla de plataforma `tenant_integrations` (0046), una fila por `(tenant_id, provider)` con `public_identifiers` (jsonb: `phone_number_id`, `page_id`, `ig_user_id`, `waba_id`, `chat_number`), `secrets_encrypted` (bytea), `key_version`, estado y marcas de último ok, error y sondeo. Sin políticas de RLS: solo `service_role`; ni `authenticated` ni `tenant_service` tocan la tabla. Los identificadores públicos son únicos globalmente por `(provider, id)`, para que un `phone_number_id` no pueda estar en dos ONG.
- **Cifrado:** AES-256-GCM a nivel de aplicación, formato `iv(12)|tag(16)|ciphertext`, AAD `<tenant_id>|<provider>` (un valor cifrado para una ONG no descifra en otra, aunque se copie la fila), claves `INTEGRATIONS_KEK_<n>` en base64 estricto de 32 bytes con `INTEGRATIONS_KEK_CURRENT`, y rotación con un script de simulacro y aplicación. Un secreto ilegible nunca se muestra: la integración queda "Con error".
- **Webhook por ONG:** `/api/webhooks/meta/<webhookKey>` (clave de 48 hex, rotable desde Ajustes). La firma `x-hub-signature-256` se valida con el App Secret **de esa ONG** antes de parsear; una clave inexistente, una ONG no activa, una integración desconectada o **credenciales ilegibles** responden el mismo **404**; con firma válida siempre 200 (un payload de otra cuenta se descarta entero y se registra sin su contenido). La coincidencia usa los identificadores públicos de la ONG. La ruta vieja `/api/webhooks/meta` queda como **cuña solo para TGG** (lee su fila de la base) hasta el cutover; **el orden del cutover es: cargar la fila de TGG antes de desplegar**, porque la cuña ya no lee variables de entorno.
- **Medición y límites (§11.2 parcial):** `tenant_usage_daily` por ONG, día y métrica (`messages_in`, `messages_out`, `nlu_calls`) y `tenant_limits` por ONG (`messages_month`, `nlu_month`, `hard_block`), con `usage_bump` atómica (security definer, solo `service_role`). Al 80 % se avisa; al superar el tope con `hard_block` el envío devuelve `limit_reached` (el chat pasa a un humano) y el NLU degrada a "no entendido". La medición **falla abierta**. **`plans` y su asignación no se hicieron: son de la F6**; mientras tanto `tenant_limits` se carga a mano.
- **Crons:** `runFanout` recorre solo las ONG activas con Meta conectada, cada una con su `getTenantDb` y sus credenciales, con timeout por ONG, presupuesto y tope duro (`hardDeadlineMs`) por debajo de `maxDuration`; el error de una ONG no frena a las demás y las respuestas llevan solo conteos. `instagram-sync` toma lotes de 40 ONG por `last_polled_at` (nulas primero) y marca como sondeada incluso a la que falla. **Límite documentado: 40 ONG por minuto** (medición simulada, no con Graph real; `docs/runbooks/limite-ong-por-minuto.md`).
- **Variables de Meta fuera del código:** `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `WHATSAPP_CHAT_NUMBER` e `IG_POLLING` ya no se leen (un test lo vigila); el número del chat público es un identificador público por ONG. Quedan `INTEGRATIONS_KEK_*`, `AI_GATEWAY_API_KEY`, `CRON_SECRET` y `RATE_LIMIT_PEPPER`.
- **Ajustes → Integraciones:** solo el Presidente (permiso `integraciones`); campos vacíos conservan lo guardado; nunca se renderiza un secreto (solo los últimos 4, y un valor de 4 caracteres o menos se enmascara por completo); el `verify_token` también se muestra solo por sus últimos 4 porque lo elige la ONG.
- **Enlaces del bot:** `getTenantSiteBase` con caché de 30 s y filtro de estado de la ONG; sigue fallando cerrado (`string | null`).

**Qué sigue**

- **Antes de producción (del usuario):** generar y guardar las KEK reales y cargarlas en Vercel; respaldo, verificación de `pgcrypto` en `extensions`, `db push` de 0046 y 0047; cutover de TGG en el orden de `docs/runbooks/integraciones-meta.md`; elegir el modelo de app de Meta por ONG (§15); una prueba con Meta real.
- **Fase 6:** panel de plataforma, alta de ONG (con fila de `tenant_branding`), suspensión y purga, `plans` y UI de límites y consumo, alertas persistentes.
- **Fase 7:** endurecimiento (ver los diferidos del informe de la F5) y piloto con una segunda ONG real.
- Pendiente de la fase: la review final de rama con opus (una sola ola de fixes).


## 26. Decisiones y estado tras la Fase 6

**Fase 6 terminada (2026-12-05, en local):** migración 0048, panel de plataforma, alta, suspensión, cancelación, exportación y purga de ONG, soporte de solo lectura y alertas persistentes; informe de salida en `docs/superpowers/spikes/FASE-6-INFORME.md` y guía operativa en `docs/runbooks/plataforma.md`. La 0048 (y también la 0046 y la 0047 de la F5) **no está aplicada** en el hospedado. Lo que sigue describe en qué se apartó la implementación del diseño de §11 y qué queda; el resto de la spec no cambia.

**Qué cambió respecto del diseño**

- **Núcleo de plataforma (0048):** `plans`, `platform_audit_log` (solo agregar, por trigger de fila y de sentencia, sin FK para sobrevivir a la purga; el `service_role` solo tiene `select` e `insert`), `platform_alerts` (sin FK), tablas de soporte, columnas nuevas de `tenants` (plan, razón de estado, `purge_after`, `purged_at`, `last_inactivity_run_at`), bucket privado `platform-exports`, y las funciones `set_tenant_status` (máquina de estados con `invalid_transition`) y `purge_tenant_rows` (devuelve los conteos de las 41 tablas con `tenant_id`).
- **Roles de plataforma (§7.4, §11.1):** `owner`, `support` y `readonly` con una tabla de capacidades única (`capability-table.ts`); cada servicio la verifica (`assertCan`) además de las acciones, y un rol sin capacidad recibe 404. Sigue sin haber sesión de superadmin dentro de una ONG.
- **Alta (§11.1):** idempotente y reanudable; las "compensaciones" son **reanudar**, no deshacer, para no dejar usuarios de Auth huérfanos. Crea la ONG, `tenant_branding` y textos y portada neutros (imagen `neutral.webp`, sin datos de TGG) y el primer Presidente con invitación.
- **Suspensión (§11.3):** la ONG suspendida o cancelada responde 503 `no-store` con una página genérica con la marca de la ONG (bajo `/acceso-denegado/servicio-no-disponible`, nunca 500); las sesiones se cortan con un ban de Auth (876000 h) a todos los usuarios de la ONG, y `tenant_is_active` corta los tokens vivos; reactivar quita el ban salvo a los deshabilitados. La invalidación de cachés es por proceso (TTL de 10 a 30 s en las otras instancias).
- **Cancelación, exportación y purga (§11.3):** retención de 90 días por defecto; exportación previa a `platform-exports` (ZIP, URL de 24 h, tope ~200 MB, sin columnas con hashes ni secretos); purga diaria por cron (`0 5 * * *`) que quita dominios propios, integraciones, Storage de 6 buckets y llama a `purge_tenant_rows`, que borra también los usuarios de Auth **dentro de la misma transacción** (desviación del diseño: GoTrue antes de la purga choca con `guard_last_presidente`). Verificable: conteos, B y TGG con los mismos conteos y hashes, auditoría que sobrevive, repetir devuelve `not_purgeable`. Se aborta si algún usuario es administrador de plataforma.
- **Soporte (§11):** habilitación por la ONG (solo Presidente), acceso del superadmin con motivo y hasta 60 minutos, **diagnóstico sin registros de negocio** que se audita antes de devolverse.
- **Alertas (§11.4):** persistentes y deduplicadas (tipo, ONG, día); en webhook, uso (soft y hard), integración ilegible, sesión cruzada, ban de Auth y purga.
- **Pendiente de §11.2:** los planes y los topes de mensajes y NLU se aplican, pero **los cupos de staff, socios y almacenamiento quedan para la F7**; el cobro (P1) sigue abierto.

**Qué sigue**

- **Antes de producción (del usuario):** aplicar 0046, 0047 y 0048 con respaldo, **confirmar en el hospedado que `postgres` puede borrar `auth.users` desde `purge_tenant_rows`**, cargar `VERCEL_API_TOKEN`/`VERCEL_PROJECT_ID`, crear el superadmin real.
- **Fase 7:** endurecimiento y piloto con una segunda ONG real. Gates previos al piloto: verificar por Graph la propiedad de los ids públicos de Meta, cupos de staff, socios y almacenamiento, lectura de soporte de registros de negocio (si se ofrece) y cobro P1. Diferidos técnicos en el informe de la F6.
- Pendiente de la fase: la review final de rama con opus (una sola ola de fixes).

## 27. Decisiones y estado tras la Fase 7

**Fase 7 terminada (2026-12-05, en local):** migraciones 0049 y 0050, cupos aplicados, verificación de propiedad de los ids públicos de Meta, endurecimiento de los diferidos de las Fases 1 a 6, runbooks, checklist de pentest, borradores legales y script de prueba de carga; informe de salida en `docs/superpowers/spikes/FASE-7-INFORME.md` y checklist de producción con go/no-go en `docs/runbooks/checklist-produccion.md`. La 0049 y la 0050 **no están aplicadas** en el hospedado (la 0046 a la 0048 sí, desde el 2026-12-05). El piloto con una segunda ONG real **no se hizo**: es un paso humano posterior.

**Qué cambió respecto del diseño**

- **Cupos (§11.2):** `staff_max`, `members_max` y `storage_mb` en `plans` y en `tenant_limits` (0049). Staff = perfiles activos con rol distinto de paciente; socios = `members.status = 'activo'`; almacenamiento = suma de `storage.objects` por prefijo de ONG, sin contar `platform-exports`. Se aplican en altas, invitaciones, reactivaciones y subidas (`assertQuota`) y se editan en el panel de plataforma. F7 aplica los límites, no cobra: el proveedor de cobro (P1) sigue abierto.
- **Meta (§10, I1 de la F5):** al guardar un id público (`phone_number_id`, `page_id`, `ig_user_id`, `waba`) se verifica contra Graph con el token de la ONG; sin token no se guarda. El guardado de integraciones es atómico y sin carrera. Los ids guardados antes de la F7 no están verificados: gate de runbook. El modelo de app de Meta por ONG (P4) sigue sin decidir.
- **Integración en error:** solo ante 401/403 o códigos de Graph 190, 10 y 200 (`isCredentialFailure`), no por destinatario inválido.
- **Alertas (§11.4):** `raise_platform_alert` atómica (0049, solo `service_role`), chequeo de PII en los `reason`, auditoría de soporte una fila por acceso y minuto.
- **Exportación (§11.3):** en ZIPs de hasta 100 MB con tope total de 5 GB y escritura en streaming (desvío del tope de ~200 MB de la F6); URL firmada por parte. El CSV neutraliza fórmulas: los textos que empiezan con `=`, `+`, `-`, `@`, tab o CR salen con un apóstrofo inicial y los números reales no se tocan.
- **Finanzas:** los saldos por caja se calculan por SQL (`finance_account_balances()`, 0050, security invoker, ejecutable por `authenticated` y `tenant_service`).
- **Operación:** alta sin huérfanos de Auth, rotación de ONG en los crons, TTL de las ONG inactivas en la caché de hosts; marca (logos decodificados, paleta y contraste) y tope de cuerpo en los webhooks.
- **Documentos del piloto:** `incidente-aislamiento`, `restore-por-ong`, `rotacion-claves`, `prueba-de-carga`, `pentest-checklist` y `checklist-produccion` en `docs/runbooks/`; borradores `docs/legal/DPA-encargado-BORRADOR.md` y `registro-bases-BORRADOR.md`. Quedan fuera de los agentes: pentest manual, revisión adversarial independiente, firma legal y el piloto.

**Qué sigue**

- **Antes del piloto (humano):** review final de rama con opus (una ola de fixes), aplicar 0049 y 0050 con respaldo y `verify-tenant-migration.sql` con `RESULTADO: PASS`, confirmar la purga de `auth.users` en el hospedado, cutover de TGG en el orden del runbook, DNS, pentest, prueba de carga, pruebas visuales en un navegador real, firma legal y el go/no-go final firmado.
- **Diferido:** minors que exigen una migración 0051 o posterior (`allowed_mime_types` de bucket, rol más estrecho del sitio público, expiry de dominios), `fixPalette` con primarios claros, invalidación entre instancias con infraestructura, cobro P1 y los riesgos listados en el informe de la F7.
