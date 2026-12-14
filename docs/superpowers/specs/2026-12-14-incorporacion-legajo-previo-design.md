# Legajo previo al alta de socio — Diseño

Fecha: 2026-12-14. Estado: pendiente de aprobación.

## Intención y por qué

Hoy, en el panel lateral de Incorporación, el botón «Convertir a socio» crea al socio de inmediato. Pero en la ONG se es socio recién cuando se abonó el canon. Antes hay un trabajo real: armar el legajo (datos, DNI, documentos) mirando la solicitud, completar lo que falte hablando con la persona, enviárselo, que ella confirme que está bien, y recién ahí cobrar y dar de alta.

## Goals

- Poder armar el legajo desde la tarjeta de Incorporación, antes de que la persona sea socia.
- Ver de un vistazo qué falta del legajo y poder reclamarlo.
- Enviar el legajo (PDF) a la persona para que lo verifique, y registrar que lo confirmó.
- Que «socio» signifique canon pagado: el botón «Canon pagado» es el que da el alta.

## Non-goals

- Portal donde la persona confirme sola (la confirmación la marca el staff tras hablar con ella).
- Cobro automático o pasarela.
- Rehacer el formulario del legajo, el PDF o los documentos: se reutilizan tal cual.

## Anti-goals

- Que alguien sin pagar aparezca como socio en listas, cuotas, cupos, dispensario o MCP.
- Más de un clic por paso del flujo.

## Constraints

- Next.js con cambios incompatibles: leer `node_modules/next/dist/docs/` antes de escribir código (AGENTS.md).
- Multi-tenant: columnas nuevas siguen el patrón de `0058`/`0085` (grants de `tenant_service` regenerados). Migraciones desde `0088`.
- Permiso `socios.editar` para armar y confirmar; `can_finance()` para registrar el canon.
- Copy es-AR. Tests focalizados, sin `test:db` completo; el aislamiento entre ONG lo prueba el usuario a mano.

## Enfoques considerados

- **A (elegido): socio en estado `en_legajo`.** Al apretar «Armar legajo» se crea la fila en `members` con un estado nuevo que no cuenta como socio. Reutiliza formulario, documentos, PDF y sincronización del legajo. Costo: hay que filtrar ese estado donde se listan socios.
- **B: borrador en el lead y crear al socio al pagar.** Más limpio en concepto, pero duplica formulario, archivos y PDF, y el pago del canon no tendría socio donde registrarse.

Lo eligió el usuario al responder la propuesta de A.

## El cómo

**Estados.** `members.status` suma `en_legajo`. Flujo: `en_legajo` → «Canon pagado» → `activo`. El estado `en_alta` queda para los casos existentes; el flujo nuevo no pasa por él (decisión mía: se confirma al revisar).

**Panel lateral de la tarjeta.** El botón «Convertir a socio» se reemplaza por una sección «Legajo»:
1. Sin legajo: botón «Armar legajo». Crea el socio `en_legajo` con los datos de la solicitud precargados (como hoy hace el diálogo de convertir) y abre el formulario del legajo.
2. Con legajo: barra «Legajo 7/10», lista de faltantes, «Editar legajo», «Enviar legajo por WhatsApp» (enlace al PDF existente) y «Legajo confirmado por la persona».
3. Con legajo confirmado: botón «Canon pagado», que registra el pago del alta en Caja (monto del plan, editable), pasa a `activo` y mueve la tarjeta a Socio.

**Faltantes.** Se calculan en el servidor con una lista de requeridos (decisión mía, ajustable después): DNI frente y dorso, datos personales y domicilio, declaración jurada firmada, consentimiento REPROCANN, médico y matrícula.

**Registro del avance.** Dos columnas nuevas en `member_onboarding`: `legajo_sent_at` y `legajo_confirmed_at`. La tarjeta del tablero muestra una insignia («Legajo 7/10», «Enviado», «Confirmado»). Las columnas del tablero no cambian.

**Candado.** «Canon pagado» solo se habilita con el legajo confirmado. Si querés saltearlo, pide confirmación explícita (decisión mía).

**Filtrado de `en_legajo`.** Se excluye de Socios, Cuotas, cupos (`quota_usage`), Dispensario y las herramientas MCP de socios. Archivos a revisar: `socios/page.tsx`, `members-table.tsx`, `dispensario/actions.ts`, `new-dispensation-dialog.tsx`, `finanzas/rules.ts`, `mcp/tools/socios.ts`, `socios/types.ts` y las funciones SQL de `0058`/`0060`.

**Convertir a socio.** La acción `convertLeadToMember` se conserva para otros usos; deja de estar en el panel lateral.

## Queda al constructor

Textos exactos, ícono de la insignia, forma del enlace al PDF y el detalle de la migración de grants.

## Riesgos

Que algún listado de socios nuevo se olvide del filtro `en_legajo`. Mitigación: un único helper de «es socio» usado por todos.
