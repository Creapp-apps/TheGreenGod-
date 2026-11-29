# Bloque 4 — Web institucional + Wizard + Reserva pública (client-side)

**Fecha:** 2026-11-29
**Estado:** Diseño (pendiente de aprobación)
**Autor:** Seba + Claude
**Spec madre:** `docs/superpowers/specs/2026-11-29-crm-reprocann-club-design.md`
**Depende de:** Fase 1 + Bloque 1/2/3 (en `main`): `contacts`, `leads`, `doctors`, `doctor_availability`, `doctor_time_off`, `appointments`, el motor de slots (`src/lib/turnos/slots.ts`), `src/lib/time/zone.ts` (`getClubTz`), `src/lib/socios/contacts.ts` (`resolveContactId`), `src/lib/turnos/url.ts`.

---

## 1. Intención y porqué

El frente público del club: una **web institucional** que dé impronta de **organización formal de la salud** (no "hippie fumón"), un **wizard guiado** que explique el trámite REPROCANN paso a paso, y la **reserva pública de turnos** (diferida del Bloque 2) para la consulta médica. Todo debe **captar al paciente como lead** en el CRM (Bloque 1) para que el equipo lo atienda. Cierra la plataforma: con esto quedan construidas todas las piezas (admin-side + client-side), restando solo enchufar las integraciones externas (Meta, Mercado Pago, delivery de avisos).

## 2. Objetivos (goals)

- **Web institucional pública** (`/`): landing estética formal/seria (blanco + verde), propuesta de valor ("Tramitá tu REPROCANN con nosotros"), cómo funciona, beneficios, FAQ, CTAs.
- **Wizard guiado** (`/tramitar-reprocann`): instructivo paso a paso del trámite (Mi Argentina → registro REPROCANN → código de vinculación → consulta médica → consentimiento → evaluación → credencial 3 años), didáctico, con CTA a reservar la consulta y a dejar datos.
- **Reserva pública de turnos** (`/turnos`): elegir médico + horario (reusa el motor de slots) + cargar datos → crea el turno `pendiente_pago` (un humano confirma/cobra).
- **Captación de leads**: form público ("Quiero tramitar / Dejanos tus datos") que crea `contact` + `lead` (`source='web'`) → alimenta la bandeja/pipeline del Bloque 1. La reserva pública también genera su lead.
- **Endpoints públicos seguros**: escrituras vía server actions server-side (sin exponer data de staff); lectura pública de slots por una action curada; **anti-abuso** (honeypot + rate-limit; captcha real diferido).
- **Branding**: sistema blanco+verde, impronta salud-formal, wordmark/monograma limpio (de-enfatizar el logo ilustrado).

## 3. No-objetivos (non-goals)

- **Sin pago real** (Mercado Pago): el turno público nace `pendiente_pago`; el cobro/confirmación llega con los tokens. La página dice "te contactamos para confirmar y abonar".
- **Sin captcha de proveedor** (Turnstile/reCAPTCHA): diferido (necesita cuenta externa). Se usa anti-abuso liviano ahora.
- **Sin social proof falso** (reseñas/prensa inventadas): el club es nuevo; la landing es honesta (evita la queja de "publicidad engañosa"). Contenido real lo carga el cliente.
- **Sin portal de autogestión del paciente** (login de pacientes): fuera de alcance.
- No se re-expone data sensible: los endpoints públicos devuelven solo lo mínimo (médico: nombre/especialidad + slots libres).

## 4. Anti-objetivos

- Un endpoint público que exponga datos de staff/pacientes o permita escrituras arbitrarias (abuso/inyección).
- Prometer plazos/resultados del Ministerio (la FAQ aclara que el plazo depende del Estado).
- Doble reserva desde el público (el motor + la exclusion constraint del Bloque 2 lo cubren).
- Una landing que parezca "narco/hippie" en vez de servicio de salud formal.

## 5. Restricciones (constraints)

- Stack y convenciones Fase 1/B1/B2/B3: Next 16 (App Router) + Supabase (RLS) + Tailwind v4 + shadcn/Base UI + Zod/RHF. Rutas públicas viven fuera de `/admin` (el `proxy.ts` solo protege `/admin`).
- **Seguridad de endpoints públicos:** las escrituras públicas corren en server actions con `createAdminClient()` (service_role) pero **validando y acotando** estrictamente (nunca pasan datos de staff; solo crean contact/lead/appointment con los campos del form). Anti-abuso: honeypot + rate-limit por IP/teléfono + validación Zod. RLS directa sigue staff-only.
- **Datos personales/salud** (Ley 25.326): consentimiento explícito en el form público antes de enviar; no se piden datos clínicos de más.
- Migraciones NO aplicadas en el bloque (gate deploy acumulado 0001–0009 si se agrega alguna; este bloque agrega `0009` solo si hace falta — ver §7).
- Vitest para lógica pura (anti-abuso, validaciones, los steps del wizard como data).
- Accesibilidad y mobile-first (es un sitio público).

## 6. Enfoque

Se extiende la app custom (mismo repo). Decisión: **la superficie pública NO abre RLS** — toda lectura/escritura pública pasa por server actions curadas que corren con service_role server-side y devuelven/aceptan solo lo mínimo. Así el público puede ver slots y reservar sin exponer la base. (Alternativa descartada: policies públicas de lectura sobre doctors/appointments → riesgo de filtrar data y difícil de acotar.)

## 7. El cómo decidido

### 7.1 Datos (migración `0009_public.sql`)
- Reusa `contacts`, `leads`, `doctors`/`availability`/`time_off`/`appointments` (B2). **Ojo con los nombres reales:** en `leads` el origen es **`channel_source`** (no existe `source`) → el público usa `channel_source='web'`. En `appointments` **no hay** columna de origen.
- **`0009` agrega:**
  - `appointments.origin text not null default 'staff' check (origin in ('staff','web'))` — la reserva pública inserta `origin='web'`; el admin ve un badge "web / sin confirmar" en `/admin/turnos` (y `/admin/leads` filtra `channel_source='web'`).
  - Tabla **`public_submissions(id, kind text, ip_hash text, identity_hash text, created_at timestamptz default now())`** + índice `(kind, created_at)` — para el rate-limit server-side (ver §7.2). RLS: sin acceso a `anon`/`authenticated` (solo service_role la lee/escribe).
- La reserva pública crea `contact` (resuelto/creado) + `appointment` `pendiente_pago` `origin='web'` + `lead` `channel_source='web'` + fila `consents`.

### 7.2 Server actions públicas (`src/app/(public)/actions.ts` o similar)
Todas corren server-side con `createAdminClient()` (service_role) y aceptan/devuelven SOLO lo mínimo.
- `getPublicDoctors(): Promise<{id; full_name; especialidad}[]>` — solo médicos `active`, campos públicos.
- `getPublicAvailability(doctorId, range): Promise<Slot[]>` — **clampea el `range`** (máx ~45 días, sin fechas pasadas → evita DoS de lectura), slots libres vía `generateSlots`, devuelve SOLO `Slot[]` (nunca `AppointmentRow`).
- `publicBookAppointment(input): Promise<{ok; error?}>` — valida (Zod + honeypot + **rate-limit DB** + consentimiento), **chequea el tope de turnos `pendiente_pago` activos por teléfono** (ej. ≤ 2), resuelve/crea `contact`, crea `appointment` `pendiente_pago` `origin='web'` + `lead` `channel_source='web'` + fila `consents`, devuelve "te contactamos para confirmar y abonar". Mapea `23P01` → `slot_ocupado`.
- `submitLead(input): Promise<{ok; error?}>` — valida (Zod + honeypot + rate-limit DB + consentimiento), crea `contact` + `lead` `channel_source='web'` + fila `consents`.
- **Anti-abuso (puro + DB):**
  - `checkHoneypot(form): boolean` (campo trampa oculto; relleno → rechazo silencioso) — puro, testeable.
  - `rateLimit(kind, ipHash, identityHash): Promise<boolean>` — cuenta en `public_submissions` los submits recientes por IP y por identidad (teléfono/email hasheados) dentro de una ventana; si supera el umbral → rechaza; si pasa, registra el submit. La IP sale de `headers()` (`x-forwarded-for` detrás del proxy de Vercel); si no hay IP confiable, el throttle recae en teléfono/email. (Rate-limit en DB, NO en memoria: el deploy es serverless/per-instance.)
  - Hashing de IP/identidad (no guardar PII en crudo en `public_submissions`).

### 7.3 Páginas públicas
- `/` **landing institucional**: hero ("Tramitá tu REPROCANN con nosotros" + CTA turno/datos), "cómo funciona" (los pasos resumidos), beneficios (lo que habilita REPROCANN: cultivo, aceites, transporte, 3 años), por qué el club (médicos REFEPS, acompañamiento, confidencialidad), FAQ (plazo depende del Ministerio; qué cobra el club vs trámite gratis), CTA final. Sin social proof falso.
- `/tramitar-reprocann` **wizard**: steps como data (`WIZARD_STEPS`), navegación paso a paso, cada step con explicación es-AR clara + CTA contextual (reservar consulta / dejar datos). Didáctico y guiado.
- `/turnos` **reserva pública**: elegir médico → ver próximos slots → form de datos (nombre, DNI, teléfono, email, consentimiento) → `publicBookAppointment` → pantalla de "reserva recibida, te contactamos". Horarios en tz del club.
- Componentes: `lead-form` (reusable, con honeypot + consentimiento), layout público (header con wordmark, footer con datos legales/privacidad).
- **Branding/diseño:** sistema blanco+verde, tipografía formal, wordmark/monograma SVG limpio (nuevo, de-enfatiza el logo ilustrado). Se aplica la skill de diseño (frontend-design) en las tareas de UI. Mobile-first + accesible.

### 7.4 Integración con el CRM
- Los leads/turnos públicos entran como cualquier otro: el staff los ve en `/admin/leads` (bandeja) y `/admin/turnos` (agenda) y los confirma/atiende. El `source='web'` los distingue.

## 8. Qué queda a criterio del builder

- Copy fino de la landing/FAQ/wizard (placeholder es-AR formal; el cliente lo revisa/completa).
- Diseño visual concreto (dentro del sistema blanco+verde formal) y el wordmark exacto.
- Rate-limit: tabla vs memoria, umbrales.
- Estructura de carpetas públicas (route group `(public)`), y si las páginas son estáticas/ISR.
- Qué estado inicial de `lead` usa el público (`nuevo` vs `calificando`).

## 9. Riesgos / dependencias

- **Superficie pública que escribe en la DB:** es el mayor riesgo. Mitigación: server actions acotadas con service_role, Zod estricto, honeypot + rate-limit, consentimiento. Captcha real (provider) diferido → dejar el "gancho" para enchufarlo.
- **Branding:** el rebrand/wordmark es criterio creativo; mantener honestidad (no narco/hippie, no social proof falso).
- Contenido real pendiente del cliente (placeholders mientras tanto).
- Pago y delivery de avisos siguen diferidos (tokens).
- Migraciones sin aplicar: gate deploy acumulado.

## 10. Decisiones del cliente (resueltas)

1. **Las 4 piezas:** web institucional + wizard + reserva pública + captación de leads.
2. **Anti-abuso:** honeypot + rate-limit ahora; **captcha real diferido** (necesita provider).
3. **Marca:** blanco + verde, impronta **organización formal de la salud**; el logo ilustrado ("green god") se de-enfatiza; wordmark/monograma limpio nuevo — **criterio creativo del builder** (posible rebrand).
4. **Sin social proof falso** (club nuevo); contenido real lo carga el cliente; placeholders es-AR formales mientras tanto.
5. **Reserva pública** = consulta médica con aliado; turno `pendiente_pago`; un humano confirma/cobra.

## 11. Decisiones técnicas resueltas (rulings, tras builder check)

- **Nombres reales:** `leads.channel_source='web'` (no existe `source`). `appointments` suma `origin` en `0009` ('staff'|'web', default 'staff'); el admin muestra badge "web / sin confirmar".
- **Migración `0009_public.sql`:** `appointments.origin` + tabla `public_submissions` (rate-limit) con RLS solo service_role.
- **Rate-limit en DB (no memoria):** deploy serverless/per-instance → memoria inservible. Cuenta por IP (de `headers()`) + identidad (teléfono/email hasheados) en `public_submissions`.
- **Consentimiento persistido:** las actions públicas insertan fila en `consents` (Ley 25.326), no solo un checkbox.
- **`getPublicAvailability` clampea el rango** (máx ~45 días, sin pasado).
- **Techo de abuso v1:** rate-limit DB + honeypot + tope de `pendiente_pago` por teléfono + consentimiento. **Diferidos:** captcha real (provider) y auto-expiración por cron de los turnos públicos no confirmados; mientras, el staff revisa/cancela los `origin='web'` desde la agenda.
- **Escrituras públicas:** service_role server-side, Zod estricto, nunca pasan datos de staff; lectura pública devuelve solo `Slot[]`/campos públicos del médico.
- Migraciones NO aplicadas (gate deploy acumulado 0001–0009).
