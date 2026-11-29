# The Green God — CRM + Bot REPROCANN para club de cultivo solidario

**Fecha:** 2026-11-29
**Estado:** Diseño (pendiente de aprobación)
**Autor:** Seba + Claude

---

## 1. Intención y porqué

El cliente es un **club de cannabis de cultivo solidario**: cultiva para sus socios. Quiere dedicarse a cultivar y que **la captación, atención, calificación y gestión burocrática corran lo más automáticas posible**. Hoy atiende a mano por Instagram y WhatsApp, pierde tiempo en burocracia y no es bueno (ni le interesa) gestionar la atención y el trámite REPROCANN.

El producto es un **CRM omnicanal con un bot de IA** que:
1. Unifica mensajes de **Instagram DM + WhatsApp** en una sola bandeja.
2. **Califica y enruta** automáticamente a cada persona (el bot pregunta, filtra y clasifica) hasta dejarla lista en el punto de pago.
3. **Deriva a un humano** cuando la persona está lista para abonar, para la bienvenida y el cierre.
4. Gestiona **médicos aliados REFEPS, turnos, pago de consulta, el expediente REPROCANN, socios y el cultivo solidario**.

Referencia estética y de mecánica: **Clinicann** (clinicann.com.ar). Adoptamos su presentación formal/seria y su mecanismo de turnos + pago online con confirmación instantánea, pero el negocio es **club de cultivo solidario**, no una clínica.

### Diferencia clave con Clinicann
Clinicann *es* la clínica médica. Nosotros somos el **club**: sumamos **médicos aliados REFEPS** (configurables) para la parte que REPROCANN exige por ley (Res. 1780/2025: solo médicos con matrícula vigente + REFEPS pueden prescribir), y el valor propio es el **cultivo solidario** + el acompañamiento del trámite.

---

## 2. Objetivos (goals)

- Bandeja **unificada IG DM + WhatsApp**, con historial por contacto.
- **Bot IA calificador** configurable que filtra, clasifica y enruta sin intervención humana hasta el punto de pago.
- **Handoff a humano** limpio: el bot se corre, avisa al equipo y pasa el contexto completo.
- **Pipeline de leads** (estados visibles tipo kanban) con clasificación automática.
- **Panel de médicos**: alta/baja de profesionales REFEPS, monto de consulta y parámetros, todo gestionado internamente desde el CRM.
- **Turnos + pago online** (confirmación al instante, sin mandar comprobantes).
- **Tracking del expediente REPROCANN** con **notificación al paciente en cada cambio de estado** (este seguimiento es nuestro diferencial frente a la queja típica de "publicidad engañosa / no hacen seguimiento").
- **Gestión de Socios** y del **cultivo solidario** (qué planta/cultivo corresponde a cada socio).
- **Recordatorios de renovación** (REPROCANN vence a los 3 años, no es automática → ingreso recurrente).
- **Web institucional** formal (estética Clinicann) con wizard guiado "Tramitá tu REPROCANN" (fase posterior).
- Dueños de toda la data en un solo sistema (decisión de arquitectura: todo custom).

## 3. No-objetivos (non-goals)

- **No** automatizamos el pago final de inscripción/membresía por bot: eso lo cierra un humano (decisión del cliente).
- **No** hacemos el trámite ante el Estado de forma 100% automática: el paciente opera en Mi Argentina / REPROCANN; nosotros acompañamos y trackeamos.
- **No** somos una clínica: no empleamos médicos, los aliamos.
- **No** construimos la web institucional + wizard en la primera fase (va después del motor de atención).

## 4. Anti-objetivos (qué sería un fracaso aunque funcione técnicamente)

- Prometer plazos o resultados del Ministerio que no controlamos (la FAQ y el bot deben aclarar que el plazo depende del Estado).
- Un paciente que paga y queda sin seguimiento ni avisos de estado (la falla que genera reseñas negativas).
- Manejar datos de salud de forma descuidada (ver Restricciones).
- Un bot que frustre: respuestas rígidas que no dejen hablar con un humano cuando la persona lo pide.

---

## 5. Restricciones (constraints)

- **Meta / WhatsApp:** el bot de WhatsApp requiere **WhatsApp Cloud API** (número verificado, app aprobada por Meta, **plantillas aprobadas** para mensajes fuera de la ventana de 24 hs). Instagram DM requiere **Instagram Messaging API** (cuenta business + página de Facebook vinculada). Ambos pasan por onboarding/revisión de Meta → hay trabajo y tiempos de aprobación que no dependen de nosotros.
- **Datos sensibles de salud:** REPROCANN implica datos de salud = **dato sensible** bajo la Ley 25.326 (Protección de Datos Personales, AR). Diseñamos con consentimiento, control de acceso por rol, y cuidado de qué se almacena y quién lo ve.
- **Marco legal cannabis:** Ley 27.350, Decreto 883/2020, Res. 1780/2025 (médico REFEPS). El club opera como cultivo solidario dentro de ese marco.
- **Pago:** pasarela **Mercado Pago** (estándar en AR, es lo que usa la referencia).
- **Stack del cliente (Seba):** Supabase + Next.js + React + Tailwind + shadcn (convención por defecto del equipo).

---

## 6. Enfoques considerados (approaches)

Se evaluaron tres caminos para el sistema. El cliente eligió **A**.

- **A — Todo custom (ELEGIDO).** Next.js (App Router) + Supabase + Meta APIs directo (WhatsApp Cloud API + Instagram Messaging) + IA con Claude (vía AI SDK). **Trade-off:** más plomería inicial de Meta (webhooks, verificación, aprobación), a cambio de ser dueños de toda la data, el inbox, el bot, los socios y el handoff en un solo sistema unificado, sin cuota de terceros y con la IA 100% a medida del filtro REPROCANN.
- **B — Inbox existente (Chatwoot) + módulo Socios custom.** Descartado: ahorra la bandeja y el handoff, pero parte la data en dos sistemas y hay que hostear/mantener Chatwoot aparte. Pega dos mundos con cinta; va contra el objetivo de unificación total.
- **C — Bot builder (ManyChat) + CRM custom.** Descartado: el más rápido para arrancar, pero cuota mensual, data partida, IA limitada a la del proveedor y handoff torpe hacia nuestro CRM. Dependencia de un tercero sobre el corazón del producto.

**Por qué A:** el valor del producto es que **todo esté unificado** (inbox + calificación IA + médicos + turnos + expediente + socios + cultivo + handoff). B y C parten la data. A es más plomería al inicio pero escala y es propiedad del cliente.

---

## 7. El cómo decidido

### 7.1 Arquitectura (mi recomendación como call)
- **Front + back:** Next.js App Router (un solo proyecto; SSR + route handlers para los webhooks de Meta/Mercado Pago). *(Next.js sobre Vite porque necesitamos servidor para webhooks, auth y SSR.)*
- **Base + auth + storage:** Supabase (Postgres + RLS + Auth + Storage para documentos). RLS estricto por rol para datos sensibles.
- **IA del bot:** Claude (familia Claude 5) vía AI SDK. El bot corre como servicio sobre los webhooks entrantes.
- **Mensajería:** WhatsApp Cloud API + Instagram Messaging API (Meta), integradas directo.
- **Pagos:** Mercado Pago (consulta médica online; confirmación instantánea vía webhook).
- **Deploy:** Vercel.
- *(La implementación debe seguir la documentación oficial vigente de cada librería — AI SDK, Meta Graph API, Mercado Pago, Next.js — no conocimiento memorizado.)*

### 7.2 Flujo del bot (calificador → handoff)
```
Entra (IG DM / WhatsApp)
│
├─ Saludo + "¿Qué querés hacer?"
│   1. Tramitar REPROCANN por primera vez
│   2. Renovar REPROCANN
│   3. Ya tengo REPROCANN → asociarme / cultivo solidario
│   4. Otra consulta
│
├─ Califica (según rama):
│   • ¿Tenés diagnóstico / médico que te indique cannabis? (sí / no / necesito uno)
│   • ¿Primera vez o renovación?
│   • Provincia
│   • Modalidad: cultivo solidario (el club cultiva) / otra
│
├─ Clasifica el lead: CALIFICADO / FALTA REQUISITO / FUERA / CONSULTA
│
├─ Si necesita médico → ofrece turno con médico aliado → pago consulta (Mercado Pago)
│
└─ CALIFICADO y listo para abonar inscripción/membresía
       → muestra precio → HANDOFF HUMANO (bienvenida + cobro + info correcta)
```
- "Otra consulta" / "falta requisito": el bot da info útil y deja al contacto **en seguimiento** (no lo descarta); puede escalar a humano si la persona lo pide en cualquier momento.
- Hay **dos momentos de pago**: (a) **consulta médica** → online por el sistema de turnos; (b) **inscripción/membresía del club** → la cierra el humano. *(A confirmar por el cliente — ver §10.)*

### 7.3 Módulos
1. **Inbox omnicanal** — conversaciones IG + WhatsApp unificadas por contacto, con el bot y el agente humano en el mismo hilo.
2. **Bot calificador** — árbol configurable + IA; clasifica y enruta; handoff.
3. **Leads / pipeline** — estados, clasificación automática, asignación a agente.
4. **Médicos** — alta/baja de profesionales REFEPS, monto de consulta, parámetros (todo interno desde el panel).
5. **Turnos + pago** — agenda por médico, reserva, pago Mercado Pago, confirmación instantánea, link de videollamada.
6. **Expediente REPROCANN** — estados del trámite (Mi Argentina → código de vinculación → consulta → carga → consentimiento → aprobación → credencial), con notificación automática al paciente en cada cambio.
7. **Socios** — membresía, estado, cuota, datos.
8. **Cultivo solidario** — vínculo socio ↔ cultivo/plantas, trazabilidad básica.
9. **Renovaciones** — recordatorios automáticos antes del vencimiento (3 años).
10. **Web institucional + wizard** — fase posterior.

### 7.4 Fases (orden de construcción propuesto)
- **Fase 1 — Motor de atención (MVP):** Inbox IG+WhatsApp, bot calificador + handoff, pipeline de leads, auth y roles. *Es lo que resuelve el dolor principal del cliente: que la atención corra sola.*
- **Fase 2 — Médicos, turnos, pago y expediente:** panel de médicos, turnos + Mercado Pago, tracking del expediente REPROCANN + notificaciones.
- **Fase 3 — Socios y cultivo solidario:** gestión de socios, cultivo solidario, recordatorios de renovación.
- **Fase 4 — Web institucional + wizard** "Tramitá tu REPROCANN".

### 7.5 Modelo de datos (boceto inicial, a refinar en el plan)
- `contacts` (persona; canal origen IG/WA, datos de contacto)
- `conversations` / `messages` (hilo omnicanal, autor: contacto/bot/agente)
- `leads` (estado de pipeline, clasificación, agente asignado) — vinculado a contact
- `doctors` (médico REFEPS, matrícula, monto consulta, activo)
- `appointments` (turno: médico, paciente, fecha, estado, pago)
- `payments` (Mercado Pago: tipo consulta/membresía, estado)
- `reprocann_cases` (expediente: estado, hitos, fechas, vigencia/vencimiento)
- `members` (socio: estado, membresía, cuota)
- `cultivation` (cultivo solidario: socio ↔ plantas/lote)
- `consents` (consentimiento de datos sensibles: contacto, fecha, versión del texto)
- `users` + roles (admin, agente, etc.)

---

### 7.6 Decisiones técnicas resueltas (calls del diseño)

Resueltas tras la revisión del diseño; son decisiones de implementación, no de negocio:

- **Actualización del expediente REPROCANN = carga manual.** Mi Argentina / REPROCANN no exponen API pública. Un agente marca cada cambio de estado en el CRM; ese cambio **dispara** la notificación al paciente. El módulo 6 es, entonces, *data-entry + motor de notificaciones*, no una integración automática con el Estado.
- **Médicos sin portal propio (Fase 2).** El cliente definió que todo se gestiona "internamente desde el panel": el admin da de alta/baja al médico, carga su disponibilidad y su monto. No hay login ni rol de médico en Fase 2. Se puede sumar un portal médico más adelante si hace falta.
- **Consentimiento de datos sensibles (Ley 25.326).** El bot incluye un **paso explícito de consentimiento antes de almacenar datos sensibles de salud**. Se registra en el modelo de datos (`consents`: contacto, fecha, versión del texto). Hasta tener consentimiento, no se guardan datos sensibles.
- **Identidad cross-canal.** Los contactos de IG y WhatsApp se **unifican por teléfono o email cuando la persona los aporta**; si no hay dato en común, quedan separados con opción de **merge manual** desde el inbox. El modelo `contacts` soporta múltiples identidades/canales por persona.
- **Handoff fuera de horario.** Hay **horario de atención configurable**. Fuera de horario, el bot avisa la demora y deja el lead en cola priorizada; el equipo lo retoma al abrir.

## 8. Qué queda a criterio del builder

- Esquema exacto de tablas, índices y políticas RLS.
- Librería de UI concreta sobre shadcn, estructura de carpetas, nombres.
- Mecánica fina de la máquina de estados del bot y del pipeline.
- Estrategia de colas/reintentos para webhooks (Meta, Mercado Pago).
- Detalle de plantillas de WhatsApp a aprobar.

## 9. Riesgos / dependencias externas

- Tiempos de aprobación de Meta (WhatsApp Cloud API + IG Messaging) pueden demorar el arranque real del bot en producción → se puede desarrollar contra números/cuentas de prueba mientras tanto.
- Verificación del negocio en Meta (Business Manager).
- Alta de la aplicación de Mercado Pago.
- El plazo del Ministerio de Salud no se controla: el producto no debe prometerlo.

## 10. Decisiones del cliente (resueltas)

1. **Canal de avisos proactivos.** Se pide **siempre teléfono + email** al inscribirse en cualquier punto de la web. Avisos por **WhatsApp (plantillas)** como canal principal + **email** de respaldo.
2. **Dinero de la consulta.** Cobro a la **cuenta del club** (checkout simple); el club liquida al médico por afuera. Sin split/marketplace.
3. **Dos pagos.** **Consulta médica = online (Mercado Pago). Asociación al club = la cierra el humano.**
4. **Cuota del club.** **Recurrente** (mensual/anual) → el módulo de Socios maneja membresía recurrente y su estado de cobro.
5. **Trazabilidad del cultivo.** A definir más adelante; probablemente **fuera de alcance**. El módulo de cultivo solidario queda mínimo ("socio con cultivo activo") y se pospone el detalle.
6. **Nombre.** **"The Green God"** es el nombre público del club (por ahora).

## 11. Base existente a reutilizar (explorado — decisión tomada)

El cliente tiene un proyecto previo, **Alma Creativa – Tatiana Méndez** (`/Users/sebamaza/Desktop/PROYECTOS DEV/Alma Creativa - Tatiana Mendez/alma-creativa-web`), de otro rubro (papelera para eventos sociales). Se exploró su código. Conclusiones:

**Stack (coincide con el nuestro):** Next.js 16 (App Router, `cacheComponents`, `proxy.ts`), React 19, Tailwind v4, shadcn sobre Base UI, Supabase (`@supabase/ssr`) con RLS en todas las tablas.

**Lo que YA está construido y se porta casi tal cual:**
- **Inbox omnicanal nativo Meta (sin BSP):** Instagram DM + Messenger + **WhatsApp Cloud API** entran por **un único webhook** (`src/app/api/webhooks/meta/route.ts`) con verificación **HMAC-SHA256**; salida por **Graph API v21.0**. Incluye parseo por canal (`src/lib/meta/receive.ts`), persistencia **idempotente** (`src/lib/meta/inbox.ts`), envío con **ventana de 24 h de WhatsApp** (`src/lib/meta/send.ts`) y **modo simulado** sin tokens. → `src/lib/meta/*`.
- **Esquema y UI de bandeja:** tablas `conversations` y `messages` (genéricas, idempotentes) + `inbox-view.tsx` / `inbox.tsx` + actions `getConversationMessages` / `markConversationRead` / `sendReply`.
- **Patrón Supabase + RLS + `proxy.ts`** (protección de `/admin/*`), auth email/password, scaffolding de back-office (sidebar, dashboard, Server Actions con guard `auth.getUser()`), patrón React Hook Form + Zod.

**Lo que NO existe y es desarrollo nuevo (el grueso):** bot IA (calificación/enrutamiento/handoff), **roles reales** (hoy es binario staff/anónimo), **Mercado Pago** (checkout + webhooks + **suscripción recurrente**), **notificaciones** (WhatsApp templates + email), **turnos**, **médicos**, **expediente REPROCANN**, **socios**.

**Decisión: NO forkear el repo entero.** Se arranca un **proyecto nuevo con el mismo stack** y se **portan los módulos reusables** (integración Meta + bandeja + patrón Supabase/RLS/proxy + auth). El catálogo/cotizador/landing de papelera está entretejido en páginas, componentes, migraciones y tipos; limpiarlo cuesta casi lo mismo que empezar limpio y dejaría deuda (la tabla `leads` mezcla web+chat, `production_stage` es de impresos, etc.).

**Riesgo heredado:** la integración Meta está codeada pero **nunca se conectó a assets reales ni se probó end-to-end** (falta Meta Business, página FB, IG profesional, número WA dedicado, Business Verification y App Review). Al integrar hay que validar las formas reales de payload (el propio `receive.ts` lo advierte).

## 12. Impacto en las fases (ajuste tras explorar Alma Creativa)

El reúso **acelera la Fase 1**: el inbox omnicanal y la plomería de Meta ya existen. La Fase 1 pasa a ser *portar inbox + scaffold + auth/roles + **bot IA (nuevo)***. El resto de las fases (médicos/turnos/pago, socios/cultivo, web/wizard) se mantienen como desarrollo nuevo.
