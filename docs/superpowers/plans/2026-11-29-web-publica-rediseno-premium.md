# Rediseño web pública premium + funnel de asociación — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rediseñar todo el sitio público de The Green God a una estética premium (verde oscuro + lima, ritmo oscuro/claro) con el funnel de asociación como eje: "asociarme" → ¿REPROCANN activo? → form de asociación (lead) o turno médico.

**Architecture:** Se evoluciona el sitio público existente en `src/app/(public)` reusando su pipeline de datos. Se agrega un sistema de tokens oscuro/claro, Framer Motion para animación con fallback reduced-motion, un nuevo flujo `/asociarme`, una migración `0012` que extiende `leads` con los campos REPROCANN, y una extensión chica del detalle de lead en el admin. Se retira `/tramitar-reprocann`.

**Tech Stack:** Next.js 16 (App Router, Turbopack), React, Tailwind v4, shadcn, Zod, react-hook-form, Framer Motion (`motion`), Supabase (`@supabase/ssr`, service_role server-side), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-web-home-redesign-design.md`

## Global Constraints

- **Next.js 16:** antes de escribir código, leer la guía relevante en `node_modules/next/dist/docs/` (ver `AGENTS.md`; esta versión tiene breaking changes).
- **Reuso:** `site-header`, `site-footer`, `brand-mark`, `faq`, `booking-flow`, `wizard-stepper` (donde aplique), y el pipeline de leads (`submitLead`, `resolveContactId`, `rateLimit`, `checkHoneypot`, `hashId`).
- **Tokens:** paleta pública con prefijo `pub-` en `src/app/globals.css`. **No tocar** los tokens del admin.
- **Accesibilidad:** contraste AA en oscuro y claro; foco visible; funnel navegable por teclado (botones/links reales, no divs); **toda** animación con fallback `prefers-reduced-motion: reduce` (contenido visible, sin movimiento).
- **Legal (Ley 27.350):** sin venta de producto, sin precios de producto, sin claims médicos/resultados. Encuadre ONG/club.
- **Seguridad:** escrituras públicas vía `createAdminClient` server-side con honeypot + rate-limit. `service_role` nunca al cliente.
- **Copy:** español rioplatense (es-AR); revisar con la skill `brand-guidelines`.
- **Test runner:** `npm test` (= `vitest run`).

## Review Focus

- **Campos REPROCANN obligatorios faltantes:** enviar el form A sin `codigo_vinculacion` o `numero_tramite` debe rechazarse con error claro, no crear lead. → test en Task 5.
- **Honeypot / rate-limit en el nuevo action:** bot que completa `website`, o reenvíos rápidos, no deben crear leads. → tests en Task 6.
- **`channel_source='asociacion'` en admin:** un origen desconocido no debe romper el drawer ni mostrar "Sin canal". → test en Task 7.
- **`prefers-reduced-motion: reduce`:** con la preferencia activa, el track de "Cómo funciona" y los reveals muestran todo el contenido sin animación. → test en Task 2.
- **URL vieja `/tramitar-reprocann`:** bookmarks/links externos no deben caer en 404 crudo; redirigir al nuevo funnel. → test en Task 13.

---

### Task 1: Sistema de tokens oscuro/claro

**Files:**
- Modify: `src/app/globals.css`

**Interfaces:**
- Produces: tokens CSS `--color-pub-night`, `--color-pub-night-2`, `--color-pub-line-dark`, `--color-pub-lime`, `--color-pub-on-night` (texto alto), `--color-pub-on-night-dim` (texto secundario). Se mantienen los tokens claros existentes.

- [ ] **Step 1:** Agregar al bloque `@theme` de `globals.css` los tokens oscuros (valores de referencia del spec 5.1: night `#0f2a1e`, night-2 `#16382a`, line-dark `#2c5a42`, lime `#b8f24a`, on-night `#eaf4ec`, on-night-dim `#9fc0ab`). No tocar tokens del admin ni los `pub-` claros.
- [ ] **Step 2:** Verificar contraste AA: texto `on-night` sobre `night`, `on-night-dim` sobre `night`, y lima sobre `night` (acentos/action). Ajustar valores si algún par no llega a AA (4.5:1 texto normal). Dejar una nota en comentario con los ratios, como ya hace el archivo.
- [ ] **Step 3:** Run: `npm run build`. Expected: compila sin error de Tailwind.
- [ ] **Step 4: Commit** — `git add src/app/globals.css && git commit -m "feat(web): tokens oscuros premium para sitio público"`

---

### Task 2: Framer Motion + primitivas de animación con reduced-motion

**Files:**
- Modify: `package.json` (dep `motion`)
- Create: `src/components/publico/motion/reveal.tsx` (wrapper de reveal al scroll)
- Create: `src/lib/publico/motion.ts` (helper de preferencia)
- Test: `src/lib/publico/motion.test.ts`

**Interfaces:**
- Produces: `prefersReducedMotion(): boolean` en `motion.ts`; componente `<Reveal>` que anima entrada al viewport salvo reduced-motion.

- [ ] **Step 1: Write the failing test** — `motion.test.ts`: `prefersReducedMotion()` devuelve `true` cuando `matchMedia('(prefers-reduced-motion: reduce)').matches` es `true`, y `false` cuando no (mockear `window.matchMedia`).
- [ ] **Step 2:** Run: `npm test -- src/lib/publico/motion.test.ts`. Expected: FAIL (módulo inexistente).
- [ ] **Step 3:** Instalar dep: `npm install motion`. Implementar `prefersReducedMotion()` en `src/lib/publico/motion.ts` (guarda SSR: si no hay `window`, `false`).
- [ ] **Step 4:** Implementar `<Reveal>` en `reveal.tsx` usando `motion` (`whileInView`, `viewport={{ once: true }}`); si `prefersReducedMotion()` es `true`, renderizar los children sin animar (opacidad/translate en estado final).
- [ ] **Step 5:** Run: `npm test -- src/lib/publico/motion.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** — `git add package.json package-lock.json src/components/publico/motion src/lib/publico/motion.ts src/lib/publico/motion.test.ts && git commit -m "feat(web): Framer Motion + Reveal con fallback reduced-motion"`

---

### Task 3: Header y Footer re-estilados + nav sin "Tramitar"

**Files:**
- Modify: `src/components/publico/site-header.tsx`
- Modify: `src/components/publico/site-footer.tsx`
- Test: `src/components/publico/site-header.test.tsx`

**Interfaces:**
- Consumes: tokens Task 1.
- Produces: header con `NAV` = Inicio / El club / Turnos y CTA "Asociarme" → `/asociarme`. Sin referencias a `/tramitar-reprocann`.

- [ ] **Step 1: Write the failing test** — `site-header.test.tsx` (React Testing Library + Vitest): renderiza `<SiteHeader/>` y afirma que **no** hay ningún link con `href="/tramitar-reprocann"`, y que existe un link con `href="/asociarme"` cuyo texto es "Asociarme".
- [ ] **Step 2:** Run: `npm test -- src/components/publico/site-header.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Reescribir `NAV` (quitar "Tramitar"; agregar "El club" → `/#el-club`), cambiar el CTA a "Asociarme" → `/asociarme`, y re-estilar header/footer a la paleta nueva (header con fondo claro o night según firma; footer night). Mantener accesibilidad (skip link, foco).
- [ ] **Step 4:** Run: `npm test -- src/components/publico/site-header.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/components/publico/site-header.tsx src/components/publico/site-footer.tsx src/components/publico/site-header.test.tsx && git commit -m "feat(web): header/footer premium + nav al nuevo funnel"`

---

### Task 4: Migración 0012 — extender `leads` con campos de asociación

**Files:**
- Create: `supabase/migrations/0012_asociacion_fields.sql`

**Interfaces:**
- Produces: columnas en `public.leads`: `codigo_vinculacion text`, `numero_tramite text`, `dni text`, `edad int`. (`channel_source` ya existe; se usará con valor `'asociacion'`.)

- [ ] **Step 1:** Escribir `0012_asociacion_fields.sql`: `alter table public.leads add column codigo_vinculacion text, add column numero_tramite text, add column dni text, add column edad int;`. Sin cambios de RLS (las policies de `leads` ya cubren columnas nuevas); los grants de `0011` aplican a la tabla.
- [ ] **Step 2:** Aplicar: `set -a && . ./.env.local && set +a && echo Y | supabase db push`. Expected: "Applying migration 0012..." sin error.
- [ ] **Step 3:** Verificar columnas (psql pooler, patrón ya usado): `select column_name from information_schema.columns where table_schema='public' and table_name='leads' and column_name in ('codigo_vinculacion','numero_tramite','dni','edad');` → 4 filas.
- [ ] **Step 4:** Regenerar tipos: `supabase gen types typescript --project-id sscpwtclnugkgymfalwb --schema public > src/types/database.types.ts`.
- [ ] **Step 5: Commit** — `git add supabase/migrations/0012_asociacion_fields.sql src/types/database.types.ts && git commit -m "feat(db): 0012 campos REPROCANN en leads"`

---

### Task 5: `asociacionSchema` (validación del form A)

**Files:**
- Modify: `src/lib/publico/schemas.ts`
- Test: `src/lib/publico/schemas.test.ts` (crear si no existe)

**Interfaces:**
- Consumes: Zod.
- Produces: `asociacionSchema` y `type AsociacionInput`. Campos: `nombre` (req), `apellido` (req), `edad` (coerce int, req, >0), `telefono` (req), `email` (email, req), `dni` (req), `codigo_vinculacion` (req, trim, min 1), `numero_tramite` (req, trim, min 1), `consentimiento` (literal true), `website` (honeypot opcional).

- [ ] **Step 1: Write the failing test** — en `schemas.test.ts`: (a) un objeto completo válido pasa; (b) falta `codigo_vinculacion` → falla con path `codigo_vinculacion`; (c) falta `numero_tramite` → falla; (d) `consentimiento:false` → falla.
- [ ] **Step 2:** Run: `npm test -- src/lib/publico/schemas.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar `asociacionSchema` en `schemas.ts` reusando los helpers existentes (`nombre`, `consentimiento`, `honeypot`) y agregando los campos nuevos como `required`.
- [ ] **Step 4:** Run: `npm test -- src/lib/publico/schemas.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/lib/publico/schemas.ts src/lib/publico/schemas.test.ts && git commit -m "feat(web): asociacionSchema con REPROCANN obligatorio"`

---

### Task 6: `submitAsociacion` (server action → lead)

**Files:**
- Modify: `src/app/(public)/actions.ts`
- Test: `src/app/(public)/actions.test.ts` (extender)

**Interfaces:**
- Consumes: `asociacionSchema` (Task 5), `createAdminClient`, `resolveContactId`, `rateLimit`, `checkHoneypot`, `hashId`, `clientIpHash`.
- Produces: `submitAsociacion(input: unknown): Promise<{ ok: boolean; error?: string }>`. Inserta `consents` (kind `asociacion_web`) y un `leads` con `channel_source:'asociacion'`, `codigo_vinculacion`, `numero_tramite`, `dni`, `edad`, y `contact_id` resuelto de nombre+apellido/tel/email. `display_name` = `"{nombre} {apellido}"`.

- [ ] **Step 1: Write the failing test** — en `actions.test.ts`, siguiendo el patrón de los tests de `submitLead` (mock de `createAdminClient`): (a) input válido → inserta lead con `channel_source:'asociacion'` y los campos REPROCANN, devuelve `{ok:true}`; (b) `website` completo (honeypot) → `{ok:true}` sin insertar; (c) falta `codigo_vinculacion` → `{ok:false, error:'datos_invalidos'}` sin insertar.
- [ ] **Step 2:** Run: `npm test -- "src/app/(public)/actions.test.ts"`. Expected: FAIL.
- [ ] **Step 3:** Implementar `submitAsociacion` espejando `submitLead`: honeypot → rate-limit (`"asociacion"`) → `safeParse(asociacionSchema)` → `resolveContactId` → insert `consents` → insert `leads` con los campos nuevos.
- [ ] **Step 4:** Run: `npm test -- "src/app/(public)/actions.test.ts"`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add "src/app/(public)/actions.ts" "src/app/(public)/actions.test.ts" && git commit -m "feat(web): submitAsociacion crea lead de asociación"`

---

### Task 7: Admin — mostrar asociación en el detalle de lead

**Files:**
- Modify: `src/lib/leads/labels.ts`
- Modify: `src/app/admin/leads-lista/actions.ts` (columnas `LEAD_COLS` / `LeadDetail`)
- Modify: `src/components/admin/leads/lead-drawer.tsx`
- Test: `src/lib/leads/labels.test.ts` (crear/extender)

**Interfaces:**
- Consumes: columnas Task 4; `LeadDetail` existente.
- Produces: `channelLabel('asociacion') === 'Asociación'`; `getLeadDetail` devuelve `codigo_vinculacion`, `numero_tramite`, `dni`, `edad`; drawer los muestra cuando el lead es de asociación.

- [ ] **Step 1: Write the failing test** — en `labels.test.ts`: `channelLabel('asociacion') === 'Asociación'` y `channelLabel('web') === 'Web'` (regresión).
- [ ] **Step 2:** Run: `npm test -- src/lib/leads/labels.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Agregar `asociacion: "Asociación"` al mapa `CHANNELS` en `labels.ts`.
- [ ] **Step 4:** En `leads-lista/actions.ts`: agregar `codigo_vinculacion,numero_tramite,dni,edad` a `LEAD_COLS` y al tipo `LeadDetail`.
- [ ] **Step 5:** En `lead-drawer.tsx`: agregar un bloque "Datos REPROCANN" que renderiza `codigo_vinculacion`, `numero_tramite`, `dni`, `edad` cuando están presentes (no romper leads sin esos campos). Mantener el estilo del drawer.
- [ ] **Step 6:** Run: `npm test -- src/lib/leads/labels.test.ts` y `npm run build`. Expected: PASS / compila.
- [ ] **Step 7: Commit** — `git add src/lib/leads/labels.ts src/app/admin/leads-lista/actions.ts src/components/admin/leads/lead-drawer.tsx src/lib/leads/labels.test.ts && git commit -m "feat(admin): datos de asociación en el detalle de lead"`

---

### Task 8: Form de asociación (Camino A) wired a `submitAsociacion`

**Files:**
- Create: `src/components/publico/asociacion/asociacion-form.tsx`
- Test: `src/components/publico/asociacion/asociacion-form.test.tsx`

**Interfaces:**
- Consumes: `asociacionSchema` (Task 5), `submitAsociacion` (Task 6), patrón de `LeadForm` (react-hook-form + zodResolver).
- Produces: `<AsociacionForm>` con los campos del spec 5.5; muestra el campo "Código de vinculación"; en éxito muestra mensaje de confirmación (patrón `LEAD_SUCCESS`).

- [ ] **Step 1: Write the failing test** — `asociacion-form.test.tsx`: enviar vacío muestra errores de los campos obligatorios (incl. "Código de vinculación"); con `submitAsociacion` mockeado devolviendo `{ok:true}`, tras completar y enviar se muestra el mensaje de éxito.
- [ ] **Step 2:** Run: `npm test -- src/components/publico/asociacion/asociacion-form.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implementar `<AsociacionForm>` espejando `LeadForm` (estilos premium), con todos los campos y honeypot, llamando a `submitAsociacion`.
- [ ] **Step 4:** Run: `npm test -- src/components/publico/asociacion/asociacion-form.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/components/publico/asociacion/asociacion-form.tsx src/components/publico/asociacion/asociacion-form.test.tsx && git commit -m "feat(web): form de asociación (Camino A)"`

---

### Task 9: Flujo `/asociarme` — bifurcación ¿REPROCANN activo?

**Files:**
- Create: `src/app/(public)/asociarme/page.tsx`
- Create: `src/components/publico/asociacion/reprocann-gate.tsx`
- Test: `src/components/publico/asociacion/reprocann-gate.test.tsx`

**Interfaces:**
- Consumes: `<AsociacionForm>` (Task 8).
- Produces: página `/asociarme` que muestra la pregunta "¿Tenés REPROCANN activo?" con dos acciones reales: **Sí** → muestra el form A (Task 8); **No** → navega a `/turnos`. Soporta `?reprocann=si` para entrar directo al form desde el hero.

- [ ] **Step 1: Write the failing test** — `reprocann-gate.test.tsx`: render del gate muestra dos controles ("Sí, ya lo tengo" y "No, todavía no"); el botón "No" es un link/acción a `/turnos`; al activar "Sí" se muestra el form (aparece el campo "Código de vinculación").
- [ ] **Step 2:** Run: `npm test -- src/components/publico/asociacion/reprocann-gate.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implementar `<ReprocannGate>` (client component): estado `si | no | null`; "No" → `<Link href="/turnos">`; "Sí" → renderiza `<AsociacionForm>` (Task 8). Leer `reprocann=si` de searchParams para abrir el form directo.
- [ ] **Step 4:** Implementar `asociarme/page.tsx` con hero corto + `<ReprocannGate>`, estilo premium.
- [ ] **Step 5:** Run: `npm test -- src/components/publico/asociacion/reprocann-gate.test.tsx`. Expected: PASS.
- [ ] **Step 6: Commit** — `git add "src/app/(public)/asociarme" src/components/publico/asociacion && git commit -m "feat(web): flujo /asociarme con bifurcación REPROCANN"`

---

### Task 10: Hero premium + arranque del funnel + banda de prueba social

**Files:**
- Modify: `src/app/(public)/page.tsx`
- Create: `src/components/publico/home/hero.tsx`
- Create: `src/components/publico/home/social-band.tsx`

**Interfaces:**
- Consumes: tokens Task 1; rutas `/asociarme` y `/turnos`.
- Produces: hero oscuro con título "Bienvenido a The Green God, tu ONG más cerca", CTAs "Quiero asociarme" (→ `/asociarme`) y "Más información" (→ `/#como-funciona`), panel derecho con "¿Tenés REPROCANN activo?" (Sí → `/asociarme?reprocann=si`, No → `/turnos`); banda de prueba social debajo (respaldos no numéricos: REFEPS, Ley 27.350, confidencialidad).

- [ ] **Step 1:** Implementar `<Hero>` y `<SocialBand>` con la paleta premium; links reales; accesible.
- [ ] **Step 2:** Montarlos al inicio de `page.tsx` reemplazando el hero actual.
- [ ] **Step 3:** Run: `npm run build`. Expected: compila.
- [ ] **Step 4:** Verificación visual con la skill `run` / dev server en `/`: hero oscuro, dos CTAs, panel Sí/No funciona (Sí→form, No→turnos).
- [ ] **Step 5: Commit** — `git add "src/app/(public)/page.tsx" src/components/publico/home && git commit -m "feat(web): hero premium + funnel + prueba social"`

---

### Task 11: "Cómo funciona" — track horizontal animado

**Files:**
- Create: `src/components/publico/home/como-funciona.tsx`
- Modify: `src/app/(public)/page.tsx`
- Test: `src/components/publico/home/como-funciona.test.tsx`

**Interfaces:**
- Consumes: `<Reveal>` / `prefersReducedMotion` (Task 2); tokens Task 1.
- Produces: sección `#como-funciona` oscura, 4 pasos en track con línea que se dibuja al scroll y nodos que laten; apila en vertical en mobile; reduced-motion muestra todo estático.

- [ ] **Step 1: Write the failing test** — `como-funciona.test.tsx`: con `prefersReducedMotion` mockeado en `true`, los 4 títulos de paso están presentes y visibles (sin depender de animación). (Pin de Review Focus reduced-motion.)
- [ ] **Step 2:** Run: `npm test -- src/components/publico/home/como-funciona.test.tsx`. Expected: FAIL.
- [ ] **Step 3:** Implementar `<ComoFunciona>` con Framer Motion (draw de la línea con `whileInView`, pulse escalonado de nodos); rama reduced-motion que renderiza línea/nodos completos y estáticos. Copy de pasos del spec 5.4. Montar en `page.tsx`.
- [ ] **Step 4:** Run: `npm test -- src/components/publico/home/como-funciona.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** — `git add src/components/publico/home/como-funciona.tsx "src/app/(public)/page.tsx" src/components/publico/home/como-funciona.test.tsx && git commit -m "feat(web): Cómo funciona animado (track horizontal)"`

---

### Task 12: Resto de secciones del home + ensamblado

**Files:**
- Modify: `src/app/(public)/page.tsx`
- Create: `src/components/publico/home/alcance.tsx` (Qué permite la autorización)
- Create: `src/components/publico/home/por-que.tsx`

**Interfaces:**
- Consumes: `<Reveal>`, tokens, `Faq`, `LeadForm`.
- Produces: secciones "Qué permite la autorización" (claro), "Por qué con el club" (claro), FAQ (reuso), Contacto (reuso `LeadForm`), con el ritmo oscuro/claro del spec 5.2.

- [ ] **Step 1:** Extraer a componentes "Qué permite" y "Por qué" (contenido ya existente en el `page.tsx` actual) con estilos claros premium y `<Reveal>`.
- [ ] **Step 2:** Ensamblar `page.tsx` en el orden del spec 5.2: Hero → SocialBand → ComoFunciona → Alcance → PorQué → FAQ → Contacto.
- [ ] **Step 3:** Run: `npm run build`. Expected: compila.
- [ ] **Step 4:** Verificación visual del home completo (dev server), incluyendo transiciones oscuro/claro.
- [ ] **Step 5: Commit** — `git add "src/app/(public)/page.tsx" src/components/publico/home && git commit -m "feat(web): secciones restantes del home + ensamblado"`

---

### Task 13: Re-estilo de `/turnos`, `/privacidad` y retiro de `/tramitar-reprocann`

**Files:**
- Modify: `src/app/(public)/turnos/page.tsx` + `src/components/publico/booking-flow.tsx` (solo estilos)
- Modify: `src/app/(public)/privacidad/page.tsx`
- Delete: `src/app/(public)/tramitar-reprocann/` (y sus tests)
- Modify: `next.config.ts` o `src/app/(public)/tramitar-reprocann/` → redirect
- Test: `src/app/(public)/redirects.test.ts` (o config de redirect verificable)

**Interfaces:**
- Consumes: tokens Task 1.
- Produces: `/turnos` y `/privacidad` con la estética nueva; `/tramitar-reprocann` **redirige** a `/asociarme` (permanente).

- [ ] **Step 1: Write the failing test** — verificar el redirect: agregar en `next.config.ts` una entrada `redirects()` de `/tramitar-reprocann` → `/asociarme` (308) y un test que importe la config y afirme que el redirect existe (source/destination). (Si el proyecto no testea config, alternativa: una ruta `tramitar-reprocann/route.ts` que haga `redirect('/asociarme')` y testear esa función.)
- [ ] **Step 2:** Run: `npm test -- "src/app/(public)/redirects.test.ts"`. Expected: FAIL.
- [ ] **Step 3:** Implementar el redirect; eliminar la página `tramitar-reprocann` (wizard) y sus tests obsoletos; re-estilar `booking-flow`/`turnos` y `privacidad` a la paleta nueva (sin tocar lógica de slots/reserva).
- [ ] **Step 4:** Run: `npm test` (suite completa) y `npm run build`. Expected: PASS / compila. Revisar que ningún link interno apunte a `/tramitar-reprocann` (`grep -rn "tramitar-reprocann" src` → solo el redirect).
- [ ] **Step 5: Commit** — `git add -A && git commit -m "feat(web): re-estilo turnos/privacidad + retiro de tramitar-reprocann"`

---

## Notas de ejecución
- Correr `npm test` completo antes de cada commit de tareas que tocan lógica (5, 6, 7, 13).
- Las tareas 1–3 son base; 4–7 el núcleo de datos/funnel; 8–12 el home; 13 cierra el resto del sitio. Orden recomendado: secuencial.
- Copy fino y textos legales: pasar por `brand-guidelines` antes de dar por cerrado.
