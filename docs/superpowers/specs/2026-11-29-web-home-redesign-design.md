# Rediseño de la web pública — Home premium + funnel de asociación

**Fecha:** 2026-11-29
**Autor:** Seba + Claude (brainstorming)
**Estado:** Diseño para aprobar
**Alcance:** **Todo el sitio público** (`src/app/(public)`): el home con el funnel de asociación como pieza central, y **todas las páginas públicas** (turnos, privacidad, y el nuevo form de asociación) adoptan el sistema visual nuevo (Dirección C, ritmo oscuro/claro). Admin sólo recibe la extensión chica del detalle de lead (5.5).

---

## 1. Intención y por qué

The Green God es un **club social de cultivo / ONG de la salud**, no una clínica. Hoy el sitio público está resuelto pero sobrio e institucional, y su hero empuja "Tramitá tu REPROCANN" como acción principal. Eso ordena mal el funnel: el objetivo real es que la gente **quiera asociarse al club**, y recién a partir de esa intención clasificarla en dos caminos.

El rediseño busca:
- Reposicionar el home alrededor de **"asociarse al club"** como acción central.
- Subir el nivel visual a **premium con carácter** (referencia: Clinicann por la calidad de información; estética más cálida y de "club", no de clínica).
- Convertir "Cómo funciona" en una secuencia **animada y encadenada**.
- Mantener el tono **formal, directo, cercano y amigable**, siempre dentro del margen legal (Ley 27.350).

## 2. Objetivos / No objetivos / Anti-objetivos

**Objetivos**
- Hero nuevo: "Bienvenido a The Green God, tu ONG más cerca" con CTA **Quiero asociarme al club** (primario) y **Más información** (secundario).
- **Arranque del funnel en el hero**: pregunta "¿Tenés REPROCANN activo?" (Sí / No) que bifurca al camino correcto.
- Banda de **prueba social** debajo del hero.
- Sección **"Cómo funciona"** como track horizontal animado (línea que se dibuja al scroll + nodos que laten).
- Estética **Dirección C** (premium con carácter) con ritmo **oscuro/claro** marcado entre secciones.
- Animaciones con **Framer Motion**, con fallback para `prefers-reduced-motion`.

**No objetivos (ahora)**
- Rediseñar el panel de administración. *Excepción decidida:* se permite una **extensión chica** del detalle de lead para mostrar los campos REPROCANN (ver 5.5); no es un rediseño.
- Rehacer el flujo de turnos (`booking-flow`): se reusa como está y se pule después.
- Autenticación de socios / cuenta de usuario en la web pública.
- Cobro de cuota / membresía paga.

**Anti-objetivos (esto sería un fracaso aunque "funcione")**
- Que parezca una tienda o que prometa venta de cannabis → riesgo legal. Nada de catálogo/precios de producto.
- Claims médicos o de resultados. El club acompaña trámite y comunidad; no cura ni promete.
- Animación "circo" que distraiga (el template de inspiración se sintió exagerado). Movimiento al servicio de la claridad.
- Texto largo ilegible por fondo oscuro mal contrastado.

## 3. Restricciones

- **Stack:** Next.js 16 (App Router, Turbopack), React, Tailwind v4, shadcn. Ver `AGENTS.md`: **leer `node_modules/next/dist/docs/` antes de escribir código** (esta versión de Next tiene breaking changes).
- **Reuso obligatorio:** `site-header`, `site-footer`, `brand-mark`, `faq`, `booking-flow`, `wizard-stepper`, y el pipeline de leads (`submitLead` en `src/app/(public)/actions.ts`, `leadFormSchema` en `src/lib/publico/schemas.ts`, mensajes en `src/lib/publico/lead-messages.ts`).
- **Tokens:** el sitio público usa tokens con prefijo `pub-` en `globals.css`. El rediseño agrega tokens de la paleta oscura **sin tocar los del admin**.
- **Accesibilidad:** contraste AA mínimo en ambos ritmos (oscuro/claro), foco visible, navegable por teclado, y **todas** las animaciones con fallback `prefers-reduced-motion: reduce` (sin movimiento, contenido visible).
- **Legal:** encuadre Ley 27.350 / REPROCANN; sin venta, sin claims. Confidencialidad de datos de salud (Ley 25.326) ya presente en el copy.
- **Seguridad:** las escrituras públicas pasan por `createAdminClient` server-side (ya es el patrón), con honeypot + rate-limit existentes. La `service_role` nunca al cliente.

## 4. Enfoques considerados (cómo se construye)

**Animación / stack** (decisión principal):
1. **Evolucionar el sitio actual + Framer Motion** — *elegido.* Reusa estructura y componentes, re-estila a paleta C, y usa Framer Motion para reveals al scroll, la línea que se dibuja y las transiciones entre secciones. Poco código, consistente cross-browser. *Trade-off:* +1 dependencia liviana y estándar.
2. **Solo CSS scroll-driven nativo (sin dep)** — descartado: soporte parcial en Safari y orquestación fina (línea + nodos + reveals coordinados) frágil y manual.
3. **GSAP + ScrollTrigger** — descartado por ahora: control máximo pero overkill y más peso; se reconsidera si se quiere scroll cinemático.

**Alcance de la reescritura:** evolucionar el sitio existente en su lugar (no rebuild). Se conserva el pipeline de datos; cambian estética, hero/funnel y "Cómo funciona".

## 5. El diseño decidido

### 5.1 Paleta (Dirección C) y ritmo oscuro/claro
Nuevos tokens `pub-` para el modo oscuro de firma (valores de referencia, el builder ajusta para cumplir AA):
- `--color-pub-night: #0f2a1e` (fondo oscuro de firma)
- `--color-pub-night-2: #16382a` (paneles sobre oscuro)
- `--color-pub-line-dark: #2c5a42`
- `--color-pub-lime: #b8f24a` (acento de acción sobre oscuro)
- Texto sobre oscuro: `#eaf4ec` (alto), `#9fc0ab` (secundario).
- Se conservan los tokens claros actuales (`pub-paper`, `pub-mist`, `pub-ink`, `pub-green-*`) para las secciones claras.

**Ritmo:** firma **oscura** en Hero, "Cómo funciona" y Footer; secciones intermedias en **claro** (papel cálido) para lectura cómoda. Las transiciones oscuro↔claro marcan la división de secciones.

### 5.2 Estructura del home (orden)
1. **Header** (reuso, re-estilado; CTA "Asociarme" visible).
2. **Hero (oscuro)** — ver 5.3.
3. **Banda de prueba social (puente)** — tira con métricas/respaldo (REFEPS, Ley 27.350, socios acompañados, vigencia 3 años). Nota: usar cifras reales; si aún no hay números de socios, mostrar respaldos no numéricos (REFEPS, Ley, confidencialidad) hasta tenerlos.
4. **Cómo funciona (oscuro)** — track horizontal animado, 4 pasos (ver 5.4).
5. **Qué permite la autorización (claro)** — Cultivo / Aceites / Traslado / Vigencia (reencuadrado del actual).
6. **Por qué con el club (claro)** — REFEPS, acompañamiento, confidencialidad.
7. **FAQ (claro)** — reuso `faq`.
8. **Contacto / lead (claro)** — reuso `LeadForm` ("¿Preferís que te contactemos?").
9. **Footer (oscuro)** (reuso, re-estilado).

### 5.3 Hero + arranque del funnel
- Kicker: "Club social de cultivo · ONG · Ley 27.350".
- Título display grande: **"Bienvenido a The Green God, tu ONG más cerca."** (acento lima en "The Green God").
- Subcopy corto de valor.
- CTAs: **Quiero asociarme al club** (lima, primario) · **Más información** (secundario, ancla a "Cómo funciona"/"El club").
- **Panel derecho = arranque del funnel:** "Empezá tu asociación — ¿Tenés REPROCANN activo?" con dos opciones:
  - **Sí, ya lo tengo** → camino A (alta directa, 5.5).
  - **No, todavía no** → camino B (turno médico, 5.6).
- "Quiero asociarme al club" (CTA principal) lleva a la **misma** bifurcación (la pregunta REPROCANN). Una sola puerta, dos caminos.

### 5.4 "Cómo funciona" (track horizontal animado)
- 4 pasos en línea horizontal, conectados por una línea que se **dibuja** (0→100%) al entrar en viewport; cada nodo "late" (pulse) al activarse, en secuencia.
- Pasos (copy base): **1 Te asociás** (un clic, elegís tu camino) · **2 Te acompañamos** (si falta, turno con médico del REFEPS) · **3 Gestionamos** (datos y solicitud ante el REPROCANN) · **4 Sos parte** (cultivo, aceites y comunidad, con respaldo legal).
- **Mobile:** se apila en vertical manteniendo el conector; la línea se dibuja de arriba hacia abajo.
- **Reduced-motion:** sin dibujo ni pulse; línea y nodos completos y estáticos.

### 5.5 Camino A — "Tengo REPROCANN activo"
Formulario de **solicitud de asociación** que cae en **Leads/Mensajes** del admin para contacto manual y proceso de alta.
- Campos: nombre, apellido, edad, teléfono, email, **DNI** (incluido, decisión: consistente con turnos y útil para el alta) + **Código de vinculación** y **Número de trámite** (REPROCANN) + consentimiento. Honeypot.
- **Código de vinculación y Número de trámite son OBLIGATORIOS** para el Camino A (quien dice tener REPROCANN activo). El `asociacionSchema` los marca `required`.
- Nuevo `asociacionSchema` (Zod) en `src/lib/publico/schemas.ts` y nueva server action (p. ej. `submitAsociacion`) en `src/app/(public)/actions.ts`, con el mismo patrón que `submitLead` (admin client, honeypot, rate-limit, `resolveContactId`).
- Resultado: crea un **lead** etiquetado como origen "asociación" con los campos REPROCANN. Mensaje de confirmación al usuario (patrón `LEAD_SUCCESS`).
- **Alta directa = sólo crea un lead** (decisión): NO crea registro en `members`, NO manda email/notificación y NO hay auth. El contacto y el alta formal son manuales desde el admin.
- **Almacenamiento (decidido): extender el modelo con campos reales.** Migración `0012_*` (convención, con RLS/grants coherentes con `0011`) que agrega columnas a `leads` para origen (p. ej. `channel_source='asociacion'`), `codigo_vinculacion`, `numero_tramite` y los datos personales que no existan (apellido/edad si hiciera falta).
- **Extensión de admin (en alcance, chica):** mostrar los campos REPROCANN en `src/components/admin/leads/lead-drawer.tsx`; agregar la etiqueta de canal/origen "asociación" en `src/lib/leads/labels.ts` (hoy sólo conoce `web/instagram/messenger/whatsapp`); e incluir los campos nuevos en `getLeadDetail` (`src/app/admin/leads-lista/actions.ts`). Cuidar los tests existentes del admin.

### 5.6 Camino B — "No tengo REPROCANN activo"
- Lleva al flujo de **turnos** existente (`booking-flow` / `/turnos`): agendar consulta con un médico cargado desde el admin.
- No se rediseña ahora; sólo se conecta la bifurcación. Pulido posterior.

### 5.6b Routing y nav (decidido)
- **Se retira `/tramitar-reprocann`** (wizard actual): el nuevo funnel (asociarme → ¿REPROCANN? → form de asociación o turnos) lo reemplaza. Una sola puerta, sin rutas duplicadas.
- Actualizar `site-header` (nav + CTA) y todos los links internos que apuntaban a `/tramitar-reprocann` para que apunten al nuevo funnel. Revisar/retirar sus tests.
- La UI del Camino A es un **form** (no el `WizardStepper`); `WizardStepper` puede quedar sin uso en público (evaluar si se elimina).

### 5.7 Interacción / navegación
- Transiciones de sección marcadas (entrada al viewport: fade/slide corto, escalonado).
- Header con cambio de estado al scrollear (compacta/condensa).
- Micro-interacciones en botones/CTA (hover/press).
- Todo bajo el presupuesto de "premium sobrio", no "circo".

### 5.9 Resto del sitio público (alcance ampliado)
Todas las páginas públicas adoptan el sistema visual nuevo (tokens oscuros/claros, header/footer re-estilados, transiciones):
- **`/turnos`** (`booking-flow`, `wizard-stepper`): **re-estilado visual** a la paleta C (no se re-arquitectura la lógica de slots/reserva). Es también el destino del Camino B.
- **`/privacidad`**: re-estilo al sistema claro premium (página de texto largo → ritmo claro, legible).
- **Form de asociación (Camino A):** nueva UI en el sistema C.
- **Header/Footer:** una sola versión re-estilada, consistente en todas las páginas.
- Consistencia: todas comparten los mismos tokens, tipografía y componentes base; el ritmo oscuro/claro se aplica por sección según el tipo de contenido.

### 5.8 Accesibilidad y performance
- `prefers-reduced-motion: reduce` desactiva animaciones; el contenido se ve completo sin JS de animación.
- Contraste AA en oscuro y claro (verificar lima sobre `pub-night` y texto secundario).
- Foco visible en ambos ritmos; navegación por teclado del funnel (los dos caminos son `button`/`link` reales, no divs).
- Framer Motion cargado de forma que no bloquee el render inicial del contenido (el contenido es visible aunque la animación no corra).

## 6. Lo que queda al builder
- Valores finales de tokens oscuros que cumplan AA (ajustar lima/secundarios si hace falta).
- Esquema exacto de la migración `0012` (nombres de columnas/tipos) sobre la decisión ya tomada de columnas reales en `leads`.
- Implementación concreta de la bifurcación (modal vs. sección vs. ruta dedicada) manteniendo la regla "una puerta, dos caminos".
- Mecánica exacta de las animaciones con Framer Motion (variants, `whileInView`, draw de la línea) respetando reduced-motion.
- Copy fino y textos legales/FAQ (revisar con brand-guidelines es-AR).

## 8. Decisiones cerradas en revisión (2026-11-29)
1. **Datos REPROCANN en admin:** se extiende el detalle de lead con campos reales (migración `0012` + mostrarlos en el drawer + label de origen "asociación"). No es rediseño del admin.
2. **Código de vinculación + Número de trámite:** obligatorios en el Camino A.
3. **`/tramitar-reprocann`:** se retira/reemplaza por el nuevo funnel; se actualizan nav y links.
4. **Alta directa:** sólo crea un lead (sin `members`, sin email, sin auth).

## 7. Riesgos
- **Legal:** cualquier copy que sugiera venta/claims. Mitigación: revisar textos contra encuadre Ley 27.350; sin producto/precios.
- **Prueba social vacía:** sin cifras reales, la banda queda de relleno. Mitigación: respaldos no numéricos hasta tener números.
- **Contraste en oscuro:** lima brillante y verdes pueden fallar AA en texto chico. Mitigación: reservar lima para acentos/acción, texto en `#eaf4ec`.
- **Scope creep del funnel:** el camino B (turnos) puede tironear a rediseñar turnos. Mitigación: fuera de alcance, sólo conectar.
