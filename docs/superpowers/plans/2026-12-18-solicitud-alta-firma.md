# Solicitud de alta a la Asociación (firma online en Documentos) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que quien quiere asociarse lea y firme online una «Solicitud de alta a la Asociación» dentro del paso Documentos (formulario web y enlace de WhatsApp), con evidencia por firma y PDF en el panel.

**Architecture:** Texto oficial fijo en `solicitud-alta.ts` (calco de `declaracion-jurada.ts`, literal del docx del abogado). La firma espera en el borrador (enlace) o en el navegador (web) hasta que se crea el lead; `createAsociacionLead` rearma el texto en el servidor y lo guarda en la tabla nueva `lead_firmas`. El panel lo muestra con una ruta PDF calco de `/declaracion`.

**Tech Stack:** Next.js (App Router, server actions; **leer `node_modules/next/dist/docs/` antes de escribir código**, AGENTS.md), Supabase/Postgres con RLS por tenant, pdf-lib, vitest, React + motion.

**Spec:** `docs/superpowers/specs/2026-12-18-solicitud-alta-firma-design.md`

## Global Constraints

- Migraciones desde `0099`. Tabla con `tenant_id`, RLS forzada, política restrictiva `tenant_isolation`, trigger `forbid_tenant_change` (patrón `0086`).
- Permisos de `tenant_service` solo por el generador `scripts/gen-tenant-service-trim.ts` desde `supabase/tests/isolation/tenant-service-grants.json`; nunca a mano.
- El texto firmado se rearma SIEMPRE en el servidor; el navegador solo manda la firma.
- Firma: PNG data URL validada con `asociacionSchema.shape.firma` (máx. `FIRMA_MAX_CHARS`).
- Copy es-AR. Texto marcado `SA_LEGAL_REVIEW = "pendiente"`.
- Tests focalizados con vitest; **no** correr `test:db` completo (el aislamiento lo prueba el usuario a mano).
- La DJ (`dj_*`) no se toca ni se migra.
- Rama `feat/solicitud-alta`; commits locales, sin push.

## Review Focus

1. Enlace abierto antes del deploy, ya con todos los archivos subidos pero sin solicitud firmada: debe caer en el paso Documentos (no saltar a la firma de la DJ), y el envío sin solicitud responde `solicitud_pendiente`.
2. Firma de la solicitud que no es un PNG válido o excede el tope: se rechaza con `datos_invalidos` y no se guarda nada.
3. Falla el insert en `lead_firmas` justo después de crear el lead: el lead se borra, se libera el borrador y el reintento funciona (no queda un lead sin su solicitud).
4. ONG sin razón social o CUIT en Ajustes: la solicitud no se puede armar y falla igual que la DJ (`documento_no_disponible`), sin firmar nada.
5. Token vencido, usado o de otra ONG en `signSolicitudByToken`: devuelve `{ ok: false }` y no escribe en el borrador.

---

### Task 1: Tabla `lead_firmas` y permisos

**Files:**
- Create: `supabase/migrations/0099_lead_firmas.sql`
- Create: `supabase/migrations/0100_tenant_service_firmas.sql` (generada)
- Create: `supabase/tests/isolation/tenant-service-grants.0091.json` (copia congelada del JSON actual)
- Modify: `supabase/tests/isolation/tenant-service-grants.json`, `scripts/gen-tenant-service-trim.ts` (`LATEST_GENERATED`, constantes y `--check` como se hizo con 0087→0091), `docs/runbooks/tenancy-rollback.md` (bloque de reversa 0100)
- Test: `src/lib/tenant/usage-scan.test.ts` (ya existente; debe seguir verde)

**Interfaces:**
- Produces: tabla `public.lead_firmas(id uuid pk, tenant_id uuid, lead_id uuid → leads on delete cascade, kind text check in ('solicitud_alta'), texto text, firma text, version text, hash text, firmada_at timestamptz, created_at timestamptz default now())`, `unique (lead_id, kind)`. `tenant_service`: select, insert.

- [ ] **Step 1:** Mirar `git show --stat ef9b3b3` (cómo se pasó de 0087 a 0091: JSON congelado, constantes, `--check`, bloque de reversa) y repetir el mismo procedimiento para 0100.
- [ ] **Step 2:** Escribir `0099_lead_firmas.sql` calcando la estructura de `0086_mcp_proposals.sql` (create table, índice por `(tenant_id, lead_id)`, RLS enable+force, política `tenant_isolation`, trigger `forbid_tenant_change`, `revoke all … from anon, authenticated, tenant_service, public`, `grant all … to service_role`). Comentario de cabecera con el porqué y «Reversa: drop de la tabla».
- [ ] **Step 3:** Agregar `"lead_firmas": ["select", "insert"]` al JSON de permisos, congelar la copia `.0091.json`, subir `LATEST_GENERATED` a `0100_tenant_service_firmas.sql` y generar: `pnpm exec tsx scripts/gen-tenant-service-trim.ts --out 0100_tenant_service_firmas.sql`.
- [ ] **Step 4:** Verificar: `pnpm exec tsx scripts/gen-tenant-service-trim.ts --check` → imprime que `0100…` coincide. Luego `pnpm exec vitest run src/lib/tenant/usage-scan.test.ts` → PASS. (Si `usage-scan` falla porque el código aún no usa `lead_firmas`, dejar el JSON y correr de nuevo al terminar la Task 3.)
- [ ] **Step 5:** Commit: `git add supabase scripts docs/runbooks && git commit -m "feat(firmas): tabla lead_firmas y permisos de tenant_service (0099/0100)"`.

---

### Task 2: Texto oficial de la solicitud (docx del abogado)

**Fuente:** `/Users/sebamaza/Downloads/solicitud membresia actualizada.docx` (oficial). El texto de los párrafos se copia **tal cual**; solo se llenan los blancos.

**Files:**
- Create: `src/lib/asociacion/solicitud-alta.ts`
- Modify: `src/lib/asociacion/declaracion-jurada.ts` (`DjPatient` suma `codigo_vinculacion?: string`; `DjDocument.signature` suma `codigo?: string`), `src/lib/asociacion/submit.ts` (`toPatient` incluye `codigo_vinculacion`)
- Test: `src/lib/asociacion/solicitud-alta.test.ts`

**Interfaces:**
- Consumes: `DjPatient`, `DjDocument`, `dateParts` de `./declaracion-jurada`; `OrgSettings`.
- Produces:
  - `export const SA_VERSION = "2026-12-18"`; `export const SA_LEGAL_REVIEW: "pendiente" | "aprobado" = "aprobado"` (texto oficial del abogado).
  - `export function buildSolicitudAlta(patient: DjPatient, org: OrgSettings, signedAt: Date): { ok: true; doc: DjDocument } | { ok: false; error: "org_incompleta" }`
  - `export function saPlainText(doc: DjDocument): string` — bloques: título+subtítulo, párrafos, (cierre solo si no está vacío), `Firma del paciente: [firmado]`, `Aclaración: …`, `DNI: …`, `Código de vinculación REPROCANN: …` (esta última línea solo si hay código).

**Contenido del documento** (`org.legal_name` va tal cual, sin sumar «Asociación Civil»; falla `org_incompleta` si falta `legal_name` o `cuit`):
- `title`: `NOTA DE SOLICITUD DE MEMBRESÍA.`; `subtitle`: `DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD.`
- `paragraphs[0]`: `Buenos Aires, {día} de {mes} de {año}.` (fecha de `signedAt` en hora de Buenos Aires; el oficial dice «BUENOS AIRES _____ DE _____ DEL 2026»)
- `paragraphs[1]`: `COMISIÓN DIRECTIVA {legal_name}`; `paragraphs[2]`: `S/D`
- `paragraphs[3..6]`, literal del oficial, con `{legal_name}` donde dice «____________ASOCIACIÓN CIVIL»:
  1. `Tengo el agrado de dirigirme a la honorable Comisión Directiva a fin de solicitarle la inscripción bajo la categoría socio adherente a {legal_name}. Para ello adjunto por la presente el certificado de inscripción al REPROCANN, conjuntamente con la indicación médica y el código de vinculación correspondiente.`
  2. `Asimismo, solicito acceder al acompañamiento y tratamiento con cannabis medicinal a través de la Asociación, atento a que no me encuentro en condiciones de obtenerlo mediante autocultivo propio. A tal fin, me comprometo a brindar información médica veraz, suficiente y actualizada, a seguir las indicaciones del equipo médico y/o técnico de la Asociación, y a informar cualquier modificación en mi situación frente al REPROCANN. La información personal y médica aportada será tratada con carácter confidencial, salvo requerimiento legal de autoridad competente.`
  3. `Me comprometo a no ceder bajo ningún título a terceros la medicina dispensada y a dejar indemne frente a eventuales investigaciones penales a la asociación y a la totalidad de sus miembros.`
  4. `Declaro que he tenido acceso al reglamento interno de la asociación y comprendo mis obligaciones y derechos como socio adherente.`
- `closing`: `""` (el oficial no trae cierre).
- `signature`: `{ label: "Firma del paciente", aclaracion: nombre y apellido, dni, codigo: patient.codigo_vinculacion }`.
- Se omite la nota «IMPORTANTE. Presentar documento de identidad y adjuntar fotocopia…»: el flujo ya pide DNI frente y dorso en el mismo paso.

- [ ] **Step 1: Tests** (calcar `declaracion-jurada.test.ts`):
  - `falla si faltan razón social o CUIT` → `org_incompleta`.
  - `llena la ONG y la fecha`: `paragraphs[0] === "Buenos Aires, 30 de noviembre de 2026."` (con `signedAt = 2026-11-30T15:00:00Z`), `paragraphs[1] === "COMISIÓN DIRECTIVA Asociación de Prueba"`, `paragraphs[3]` contiene `a Asociación de Prueba. Para ello adjunto`.
  - `texto oficial literal`: `paragraphs[5] === "Me comprometo a no ceder bajo ningún título a terceros la medicina dispensada y a dejar indemne frente a eventuales investigaciones penales a la asociación y a la totalidad de sus miembros."`
  - `título y versión`: `doc.title === "NOTA DE SOLICITUD DE MEMBRESÍA."`, `doc.subtitle === "DECLARACIÓN JURADA Y COMPROMISO DE INDEMNIDAD."`, `doc.version === SA_VERSION`, `doc.closing === ""`.
  - `saPlainText` no tiene bloques vacíos (`not.toMatch(/\n\n\n/)`), termina con `Código de vinculación REPROCANN: ABC123` cuando el paciente lo trae y sin esa línea cuando no.
- [ ] **Step 2:** `pnpm exec vitest run src/lib/asociacion/solicitud-alta.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Cambios de tipos opcionales: no deben alterar la DJ ni sus tests.
- [ ] **Step 4:** Test → PASS; correr también `declaracion-jurada.test.ts` → PASS.
- [ ] **Step 5:** Commit: `feat(firmas): texto oficial de la solicitud de membresía`.

---

### Task 3: Guardado y PDF generalizado

**Files:**
- Create: `src/lib/asociacion/solicitud-firma.ts`
- Modify: `src/lib/asociacion/declaracion-pdf.ts`
- Test: `src/lib/asociacion/solicitud-firma.test.ts`, `src/lib/asociacion/declaracion-pdf.test.ts`

**Interfaces:**
- Consumes: `TenantDb` de `@/lib/tenant/db`.
- Produces:
  - `export function firmaHash(texto: string, firma: string): string` — SHA-256 hex de texto+firma (igual a `dj_hash`).
  - `export async function insertSolicitudFirma(db: TenantDb, a: { leadId: string; texto: string; firma: string; version: string; firmadaAt: Date }): Promise<{ ok: boolean }>` — inserta `kind: "solicitud_alta"` con el hash; `ok:false` si falla (loguea sin datos sensibles).
  - `DjPdfInput` suma `pdfTitle?: string` (default `"Declaración jurada del paciente"`). El bloque de firma del PDF pasa a ser genérico: la cola del texto es **desde el bloque que empieza con `Firma` hasta el final**; la primera línea es la etiqueta y cada bloque siguiente se dibuja como fila «Clave: valor» (partido en el primer `:`). Con el texto de la DJ el PDF debe quedar idéntico al actual. Si el texto no trae ningún cierre (bloque vacío) no se dibuja nada extra.

- [ ] **Step 1: Tests.** `firmaHash` determinista y sensible a texto y a firma; `insertSolicitudFirma` con cliente falso: payload con `lead_id`, `kind: "solicitud_alta"`, `hash === firmaHash(...)`, `firmada_at` ISO; error del cliente → `{ ok:false }`. En `declaracion-pdf.test.ts`: (a) con un `saPlainText` que trae 4 filas de firma (incluido `Código de vinculación REPROCANN`) el PDF se arma y contiene las 4 (extraer texto como ya lo hace ese test, o comprobar que se genera sin error y con ≥1 página); (b) con la DJ de siempre el resultado no cambia (los tests existentes siguen verdes); (c) emoji en el texto no rompe.
- [ ] **Step 2:** Correr ambos → FAIL. **Step 3:** Implementar (no refactorizar el cálculo de `dj_hash`). **Step 4:** Correr ambos + resto de `declaracion-pdf.test.ts` → PASS.
- [ ] **Step 5:** Commit: `feat(firmas): guardado de firmas y PDF con bloque de firma genérico`.

---

### Task 4: `createAsociacionLead` exige y guarda la solicitud

**Files:**
- Modify: `src/lib/asociacion/submit.ts` (firma y cuerpo de `createAsociacionLead`), `src/lib/publico/schemas.ts` (`asociacionWebSchema` suma `firma_alta`), `src/app/(public)/actions.ts` (`submitAsociacion`), `src/app/(public)/asociarme/firmar/[token]/actions.ts` (`submitByToken`)
- Test: tests existentes de `submit` / `actions.test.ts` de ambos lados (actualizar llamadas) + casos nuevos

**Interfaces:**
- Consumes: `buildSolicitudAlta`, `saPlainText` (Task 2); `insertSolicitudFirma` (Task 3).
- Produces: `createAsociacionLead(db, v, firma, signedAt, docs, consentCheck, cultivoAt, solicitud: { firma: string; firmadaAt: Date } | null)`. Si `solicitud` es null → `{ ok:false, error:"solicitud_pendiente" }` sin crear nada. Si la ONG no puede armar el texto → `documento_no_disponible`. Tras crear el lead inserta la firma; si falla, **borra el lead creado** y devuelve `{ ok:false, error:"error" }`. `asociacionWebSchema` suma `firma_alta: asociacionSchema.shape.firma`.

- [ ] **Step 1: Tests nuevos** (cliente falso como el de `actions.test.ts`): (a) sin solicitud → `solicitud_pendiente` y cero inserts en `leads`; (b) con solicitud → un insert en `lead_firmas` con `texto` que empieza con `NOTA DE SOLICITUD DE MEMBRESÍA.` y `version === SA_VERSION`; (c) falla el insert de `lead_firmas` → el lead se borra, devuelve `error` y en el enlace el borrador se libera (`releaseDraft`) y un segundo intento funciona; (d) `firma_alta` inválida en `submitAsociacion` → `datos_invalidos`, sin inserts.
- [ ] **Step 2:** Correr los tests tocados (`pnpm exec vitest run src/lib/asociacion src/app/\(public\)`) → FAIL en los nuevos.
- [ ] **Step 3:** Implementar. En `submitAsociacion` armar `solicitud = { firma: v.firma_alta, firmadaAt: new Date() }`. En `submitByToken` leerla del borrador (`claim.data.sa_firma`, `claim.data.sa_firmada_at`, helper de Task 5) y pasarla; si falta → `{ ok:false, error:"solicitud_pendiente" }` liberando el claim. Agregar `solicitud_pendiente` a `leadErrorMessage` en `src/lib/publico/lead-messages.ts` con copy «Falta firmar la solicitud de alta. Volvé al paso de documentos.».
- [ ] **Step 4:** Correr tests → PASS; actualizar las llamadas viejas de los tests existentes a la nueva firma.
- [ ] **Step 5:** Commit: `feat(firmas): el envío exige y guarda la solicitud de alta firmada`.

---

### Task 5: Enlace de firma — servidor

**Files:**
- Modify: `src/app/(public)/asociarme/firmar/[token]/actions.ts`, `src/lib/asociacion/borrador.ts` (solo si hace falta helper), `src/app/(public)/asociarme/firmar/[token]/page.tsx`
- Create: `src/lib/asociacion/solicitud-borrador.ts`
- Test: `src/app/(public)/asociarme/firmar/[token]/actions.test.ts`, `src/lib/asociacion/solicitud-borrador.test.ts`

**Interfaces:**
- Produces:
  - `SA_KEY = "sa_firma"`, `SA_AT_KEY = "sa_firmada_at"`; `export function solicitudFromDraft(data: Record<string, string | undefined>): { firma: string; firmadaAt: Date } | null` — válida solo si la firma pasa `asociacionSchema.shape.firma` y la fecha parsea.
  - `export async function signSolicitudByToken(token: string, firma: string, code?: string): Promise<{ ok: boolean; error?: string; retryAfter?: number }>` — gate de ráfagas como las otras; valida la firma con el schema (`datos_invalidos` si no); `loadDraftByToken`; guarda `sa_firma` y `sa_firmada_at` con `saveDraftField`.
  - `previewOf`/`unlockByToken`/`firmarPageData` devuelven además `solicitud: DjDocument | null` y `solicitudFirmada: boolean` (con código de ingreso, recién tras validarlo, como `doc`).

- [ ] **Step 1: Tests.** `solicitudFromDraft`: devuelve null sin firma, con firma no-PNG y con fecha inválida; devuelve datos con ambos válidos. `signSolicitudByToken`: token válido guarda ambas claves; token vencido/usado/de otra ONG → `{ ok:false }` y el borrador no cambia; firma inválida → `datos_invalidos`; con código requerido y sin código → `{ ok:false }`. `firmarPageData` con borrador firmado → `solicitudFirmada: true`.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar. `docsOf`/descartar: `solicitudFirmada` sale de `solicitudFromDraft(draft.data) !== null`. Armar `solicitud` con `buildSolicitudAlta(toPatient(datos), await loadOrg(db), new Date())` dentro de `previewOf`. Pasar los campos nuevos desde `page.tsx` a `FirmarPorLink`.
- [ ] **Step 4:** Correr tests → PASS.
- [ ] **Step 5:** Commit: `feat(firmas): firma de la solicitud de alta en el enlace (servidor)`.

---

### Task 6: Formulario web — servidor

**Files:**
- Modify: `src/app/(public)/actions.ts` (`previewDeclaracion`)
- Test: `src/app/(public)/actions.test.ts`

**Interfaces:**
- Produces: `previewDeclaracion(input)` devuelve `{ ok: true; doc: DjDocument; solicitud: DjDocument } | { ok: false; error }`; si la ONG no puede armar alguno → `documento_no_disponible`.

- [ ] **Step 1: Tests.** `previewDeclaracion` con datos válidos devuelve `solicitud.title === "NOTA DE SOLICITUD DE MEMBRESÍA."`; con ONG sin CUIT → `{ ok:false, error:"documento_no_disponible" }`.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar. **Step 4:** Correr → PASS.
- [ ] **Step 5:** Commit: `feat(firmas): vista previa de la solicitud en el formulario web`.

---

### Task 7: Pantallas — tarjeta de firma en Documentos

**Files:**
- Modify: `src/components/publico/asociacion/firma-stage.tsx` (props `ariaLabel?`, `submitLabel?`, `hint?`; defaults = textos actuales de la DJ), `src/components/publico/asociacion/docs-stage.tsx`, `src/components/publico/asociacion/asociacion-form.tsx`, `src/components/publico/asociacion/firmar-por-link.tsx`
- Create: `src/components/publico/asociacion/solicitud-alta-card.tsx`
- Test: `src/components/publico/asociacion/solicitud-alta-card.test.tsx`

**Interfaces:**
- Produces: `export function SolicitudAltaCard(props: { doc: DjDocument; firmada: boolean; pendiente?: boolean; onSign: (firma: string) => Promise<{ ok: boolean; error?: string }> }): JSX.Element` — tarjeta «Solicitud de alta a la Asociación» con botón «Leer y firmar» que abre `FirmaStage` (`submitLabel: "Firmar solicitud"`), se marca ✓ «Firmada» al terminar y, si `pendiente` (intentó continuar sin firmar), resalta el aviso «Firmá la solicitud para continuar.».
- Se renderiza **arriba** de `DocumentosStep` en `DocsStage` (web) y en el paso `"docs"` de `FirmarPorLink`.

- [ ] **Step 1: Tests** (`@testing-library/react`, como `documentos-step.test.tsx`): sin firmar muestra «Leer y firmar» y no «Firmada»; con `firmada` muestra «Firmada»; con `pendiente` muestra «Firmá la solicitud para continuar.»; al confirmar firma llama `onSign` con el PNG.
- [ ] **Step 2:** Correr → FAIL.
- [ ] **Step 3:** Implementar la tarjeta y cablear:
  - **Web:** `AsociacionForm` guarda `solicitud` (de `previewDeclaracion`) y `firmaAlta` en estado; `DocsStage` recibe `solicitud`, `firmaAlta`, `onSignSolicitud`; «Continuar» (`onDone`) solo avanza si hay `firmaAlta`, si no marca `pendiente`. `onSign` de la DJ manda `firma_alta: firmaAlta` en `submitAsociacion`.
  - **Enlace:** `FirmarPorLink` recibe `solicitud`/`solicitudFirmada` (también desde `unlockByToken`), llama `signSolicitudByToken(token, firma, needsCode ? code : undefined)`; `step` inicial = `"firma"` **solo si** todos los archivos y la solicitud están firmados; el `onDone` del paso docs exige solicitud firmada.
- [ ] **Step 4:** Correr tests de componentes (`pnpm exec vitest run src/components/publico/asociacion`) → PASS, incluidos `documentos-step.test.tsx` y `asociacion-celebration.test.tsx` sin cambios.
- [ ] **Step 5:** Commit: `feat(firmas): tarjeta de firma de la solicitud de alta en Documentos`.

---

### Task 8: Panel — ver la solicitud y checklist del legajo

**Files:**
- Create: `src/app/admin/leads/[id]/solicitud/route.ts`
- Modify: `src/components/admin/leads/lead-drawer.tsx` (sección «Solicitud de alta»), la acción que arma `detail` del lead (suma `solicitud_firmada_at: string | null`), `src/lib/socios/legajo-estado.ts` (`solicitudFirmada` en `LegajoRequisitosInput`; ítem `{ key: "solicitud", label: "Solicitud de alta firmada", ok }`), `src/app/admin/incorporacion/legajo-actions.ts` (pasar `solicitudFirmada`)
- Test: `src/lib/socios/legajo-estado.test.ts` (actualizar totales y agregar caso)

**Interfaces:**
- Produces: `GET /admin/leads/:id/solicitud[?descargar=1]` (mismos permisos, validación UUID, 404 sin firma, `Cache-Control: private, no-store`, nombre `solicitud-alta-{dni}.pdf`) armado con `buildDeclaracionPdf({ …, pdfTitle: "Solicitud de alta a la Asociación" })` desde `lead_firmas` filtrando `kind = 'solicitud_alta'`.

- [ ] **Step 1: Tests.** `legajoRequisitos`: con `solicitudFirmada: false` el ítem `solicitud` está `ok:false` y `total` sube en 1 respecto de hoy; con `true`, `ok:true`. Actualizar los tests existentes que dependen de `total`/`done`.
- [ ] **Step 2:** Correr `pnpm exec vitest run src/lib/socios` → FAIL.
- [ ] **Step 3:** Implementar la ruta calcando `declaracion/route.ts`; sección en `lead-drawer.tsx` calcada de la de la DJ (✓ Firmada el…, «Visualizar» y «Descargar PDF»); `legajo-actions.ts` lee `lead_firmas` del lead de la tarjeta.
- [ ] **Step 4:** Correr tests de `src/lib/socios` → PASS.
- [ ] **Step 5:** Commit: `feat(firmas): la solicitud de alta se ve en el panel y cuenta en el legajo`.

---

### Task 9: Verificación final

- [ ] **Step 1:** `pnpm exec tsc --noEmit` → sin errores.
- [ ] **Step 2:** `pnpm exec eslint src supabase scripts` sobre los archivos tocados → sin errores nuevos.
- [ ] **Step 3:** `pnpm exec vitest run src/lib/asociacion src/lib/socios src/lib/tenant "src/app/(public)" src/components/publico/asociacion` → todo PASS.
- [ ] **Step 4:** `pnpm exec tsx scripts/gen-tenant-service-trim.ts --check` → coincide.
- [ ] **Step 5:** Prueba manual (la hace el usuario): aplicar 0099/0100, abrir `/asociarme` y un enlace `/asociarme/firmar/<token>`, firmar la solicitud en Documentos, firmar la DJ, y ver el PDF en el lead. Probar que otra ONG no ve la firma.
- [ ] **Step 6:** Actualizar la memoria del proyecto con el estado (rama, 0099/0100 sin aplicar, código sin desplegar).

---

## Self-review

- **Cobertura del spec:** tabla+permisos (T1), texto y versión (T2), evidencia con hash y PDF (T3), envío que exige y guarda con rollback del lead (T4), enlace y borrador (T5), web (T6), tarjeta obligatoria en Documentos (T7), panel y legajo (T8), tests focalizados y verificación (T9). Las 4 decisiones del spec están cubiertas: fecha del texto = envío (T4 usa `new Date()` en el texto; `firmada_at` de enlace viene del borrador), obligatoria también para enlaces viejos (T7, paso inicial), copia por email sin cambios, legajo como ítem del checklist + PDF (T8).
- **Consistencia de nombres:** `buildSolicitudAlta`, `saPlainText`, `SA_VERSION`, `insertSolicitudFirma`, `firmaHash`, `solicitudFromDraft`, `signSolicitudByToken`, `solicitud_pendiente` se usan igual en todas las tareas.
- **Riesgo conocido:** T1 depende del procedimiento exacto del generador; se referencia el commit `ef9b3b3` como modelo en vez de repetirlo acá.
