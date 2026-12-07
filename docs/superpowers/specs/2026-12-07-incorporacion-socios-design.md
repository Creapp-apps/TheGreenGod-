# Incorporación de socios (del formulario web al socio al día) — Diseño

Fecha: 2026-12-07. Estado: pendiente de aprobación.

## Intención y por qué

Hoy el circuito se corta cuando el admin aprieta «convertir a socio»: el lead pasa a `socio`, sale de todos los embudos y nadie sabe que falta llamar a la persona, explicarle el costo del alta y de la expensa, cobrar y activarla. Caso real: Micaela Krywionok completó `/asociarme` y quedó «convertida», sin ninguna acción pendiente visible.

El nicho no tiene una forma estándar de hacer esto. La app debe imponer un **orden de trabajo** común a todas las ONG y dejar que cada una configure **sus valores** (alta, expensa, si el alta se descuenta). El estándar son los pasos, no los precios.

## Goals

- Un flujo único y visible de 5 pasos entre el formulario y el socio activo, con responsable y vencimiento por paso.
- Una bandeja «Incorporación» que muestre quién está en qué paso y qué está vencido.
- Plan de cuotas configurable por ONG (alta, expensa, período, alta descontable).
- Mensaje de condiciones armado automáticamente desde el plan, listo para mandar por WhatsApp.
- Registro de qué se acordó y cuándo (snapshot de condiciones aceptadas).
- Alta pagada registrada en Finanzas y, en la entrega 2, descontada automáticamente de la primera expensa.

## Non-goals

- Cobro automático o pasarela de pago.
- Precios impuestos por la plataforma: los valores son siempre de cada ONG.
- Rehacer el embudo de leads existente ni cambiar el significado de `leads.status`.
- Tocar datos clínicos o del REPROCANN más allá del paso «documentación completa».

## Anti-goals

- Que el paso nuevo se vuelva burocracia: si registrar un paso lleva más de un clic o dos, falló.
- Que una ONG vea o pise la configuración, los socios o los pagos de otra (multi-tenant).
- Que el crédito del alta genere saldos que no cierran con la caja.

## Constraints

- Next.js con cambios incompatibles: leer `node_modules/next/dist/docs/` antes de escribir código (AGENTS.md).
- Multi-tenant: toda tabla nueva con `tenant_id`, RLS y acceso por `getTenantDb`; funciones SQL `security definer` con `current_tenant_id()` como en `0030_tenant_functions.sql`.
- Migraciones nuevas desde `0058`. Las 0046–0047 siguen pendientes de aplicar en el hospedado: avisar antes de desplegar.
- Permisos: `socios.editar` para avanzar pasos; `can_finance()` para registrar el pago del alta.
- Copy en es-AR, estilo existente del admin. Las pruebas de aislamiento entre ONG las hace el usuario a mano; no correr `test:db` completo; tests focalizados.

## Enfoques considerados

- **A. Checklist sobre el socio.** Rápido y liviano, pero los montos quedan a mano y no se estandariza nada.
- **B. Más estados en `leads` y convertir al pagar.** Reusa el tablero de leads, pero cambia el significado de «convertir» y rompe casos como el de Micaela, que ya está convertida.
- **C. A + plan de cuotas configurable + mensaje automático** (elegido por el usuario, «a fondo»). Es el que convierte el flujo en un estándar vendible. Se entrega en dos tandas para poder usarlo ya.

## El cómo (decisiones)

### Pasos (el estándar)

| Paso | Clave | Quién lo mueve | Qué pasa |
|---|---|---|---|
| 1. Formulario recibido | `por_contactar` | Automático al crear el lead web | Aparece en la bandeja con vencimiento (por defecto 2 días). |
| 2. Contactada | `contactada` | Agente | Se pidió teléfono / se habló; se envía el mensaje de condiciones. |
| 3. Condiciones aceptadas | `condiciones_aceptadas` | Agente | Guarda snapshot de condiciones; **acá se convierte a socio** con estado `en_alta`, `fee_amount` y `fee_period` cargados del plan. |
| 4. Alta pagada | `alta_pagada` | Finanzas | Se registra el ingreso en caja con categoría «Alta de socio». |
| 5. Socio activo | `activa` | Automático | Al registrarse el primer pago de expensa (con el crédito aplicado en la entrega 2), `members.status` pasa a `activo`. |

Retroceder un paso o marcar «no avanza» (`descartada`) queda permitido, con nota.

### Datos (migración `0058_onboarding.sql`)

- **`business_settings`**, key `incorporacion_plan` (mismo patrón que `bot_faq`): `{ alta_monto, expensa_monto, expensa_periodo: 'mensual'|'anual', alta_descontable: boolean, vencimientos_dias: { por_contactar, contactada, condiciones_aceptadas, alta_pagada }, mensaje: string }`. Parseo tolerante como `parseBotFaq`. El mensaje es una plantilla con `{nombre}`, `{alta}`, `{expensa}`, `{descuento}`.
- **`member_onboarding`**: `id`, `tenant_id`, `lead_id` (único), `member_id` (nullable hasta el paso 3), `step` (check de los 5 pasos + `descartada`), `step_changed_at`, `due_at`, `assigned_to`, `terms_accepted_at`, `terms_snapshot jsonb` (plan vigente al aceptar), `alta_amount`, `alta_credit numeric default 0`, `notes`, `created_at`, `updated_at`. RLS por tenant como el resto.
- **`members.status`**: ampliar el check a `('activo','inactivo','en_alta')`.
- **Finanzas**: categoría de sistema «Alta de socio» (ingreso) sembrada por tenant, y RPC `finance_register_member_alta(member_id, account, amount, paid_on, note)` que inserta el movimiento y avanza el onboarding a `alta_pagada`, siguiendo el estilo de `finance_register_member_payment`.
- Creación del onboarding: al insertarse el lead web en `/asociarme` (`src/app/(public)/actions.ts`) y por botón «Iniciar incorporación» en la ficha de un socio sin pagos (cubre a Micaela sin backfill automático).

### UI

- **Ajustes → Incorporación**: formulario del plan y vista previa del mensaje.
- **Admin → Incorporación**: **tablero kanban** como vista principal. Hoy no existe ningún kanban ni librería de arrastre en el proyecto: se construye de cero. Convive con `/admin/leads-lista`; no la reemplaza.
  - Columnas: Por contactar, Contactada, Condiciones aceptadas, Alta pagada. «Activa» y «Descartada» van en un cajón «Cerradas» colapsado (call mío) para que el tablero no se llene.
  - Tarjeta: nombre, días en el paso, responsable y marca de vencida. Al tocarla abre la ficha (mensaje de condiciones, pago del alta, notas).
  - Mover una tarjeta **no cambia el estado a ciegas**: cada columna tiene su regla. Hacia «Condiciones aceptadas» abre el diálogo de convertir con el plan precargado; hacia «Alta pagada» pide registrar el pago en caja; hacia «Contactada» pide una nota opcional. Si la regla falla, la tarjeta vuelve a su columna.
  - Escritorio: arrastrar y soltar con `@dnd-kit/core` (verificar compatibilidad con la versión de React del proyecto antes de sumarla; alternativa: HTML5 nativo, peor en táctil). Móvil: columnas con scroll horizontal y botón «Pasar al siguiente paso» en cada tarjeta, sin arrastre.
  - Filtros por responsable y por vencidas.
- **Ficha del lead / socio**: línea de tiempo de pasos, botón «Copiar/enviar condiciones» (usa el inbox existente cuando hay conversación) y registro de pago del alta.
- **Dashboard**: contador «Incorporaciones vencidas».

### Entrega 1 (usable ya)

Plan configurable, `member_onboarding` con los 5 pasos, estado `en_alta`, bandeja, mensaje armado, snapshot de condiciones, conversión con cuota precargada, pago del alta en Finanzas y botón para iniciar incorporación de socios ya convertidos. El descuento del alta se muestra como dato (`alta_credit`) pero se aplica a mano al cobrar la primera expensa.

### Entrega 2

- Crédito automático: `finance_register_member_payment` descuenta `alta_credit` de la primera expensa; `member_payments` gana `credit_applied numeric default 0` y el período cuenta como pago si `amount + credit_applied >= expensa`.
- Vencimientos como avisos (panel y cron existente) y paso 5 automático.
- El bot responde cuota y alta desde el plan cuando `bot_faq.cuota` está vacío.
- Métricas del embudo (tiempo por paso, conversión).

## Qué queda al builder

- Caso límite del crédito: si el crédito cubre toda la expensa, el pago no tiene movimiento de caja. Propuesta mía: volver nullable `member_payments.movement_id` con check `amount > 0 or credit_applied > 0`, y consumir el crédito sobre las primeras expensas hasta agotarlo. Confirmar al implementar la entrega 2.
- Nombres exactos de columnas, índices y textos de UI.
- Si el paso 5 también exige «documentación REPROCANN completa» (mi propuesta: no en la entrega 1; es un chequeo informativo en la ficha).
- Orden de migraciones frente a las 0046–0047 pendientes.

## Calls míos (para que los revises)

- Convertir a socio en el paso 3 y no antes ni después del pago.
- Estado `en_alta` en `members` en vez de un campo aparte.
- Vencimientos por defecto: 2 días por paso, editables por ONG.
- Sin backfill automático para socios ya convertidos: se inician a mano.
- Alta descontable como opción por ONG, apagada por defecto.
