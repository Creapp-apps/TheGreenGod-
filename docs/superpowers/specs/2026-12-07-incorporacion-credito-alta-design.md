# Incorporación de socios — Entrega 2, pieza 1: crédito automático del alta

Complementa `2026-12-07-incorporacion-socios-design.md`. Las otras piezas de la entrega 2 (avisos, bot, métricas) se diseñan aparte.

## Intención
Cuando el alta es descontable, el socio no debería pagar dos veces: el crédito (`member_onboarding.alta_credit`) se descuenta solo de sus primeras expensas, y la caja solo recibe lo que se cobró de verdad.

## Decisiones (aprobadas por el usuario el 2026-12-07)
- `member_payments` gana `credit_applied numeric(14,2) not null default 0`. Un período está pagado si `amount + credit_applied` cubre la expensa.
- `member_onboarding` gana `alta_credit_used numeric(14,2) not null default 0` (check `<= alta_credit`). El crédito disponible es `alta_credit - alta_credit_used`; `alta_credit` queda como registro de lo acordado.
- `finance_register_member_payment` conserva su firma. `p_amount` es lo que entra a caja y puede ser 0 solo si el crédito cubre el hueco. El crédito aplicado es `least(disponible, greatest(expensa - p_amount, 0))`, con la expensa de `members.fee_amount`. Si el socio no tiene expensa cargada o no tiene crédito, se comporta como hoy.
- Con `p_amount = 0` no se crea movimiento de caja: `member_payments.movement_id` pasa a admitir nulo y el check de monto pasa a `amount > 0 or credit_applied > 0` (más `amount >= 0`).
- Un crédito mayor que una expensa se consume en las expensas siguientes hasta agotarse.
- La función pura `creditToApply` (TS) replica la cuenta para mostrar el descuento en el diálogo de cobro antes de confirmar.

## Non-goals
Cobro automático, devolución de crédito sobrante, cambios al paso del alta ni a las pantallas del tablero.

## Qué queda al builder
Nombres de índices y textos de UI; mostrar el crédito aplicado en el historial de pagos de la ficha del socio.
