# Crédito automático del alta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** descontar solo `alta_credit` de las primeras expensas y registrar en caja únicamente lo cobrado.

**Architecture:** columnas nuevas + `create or replace` del RPC de pagos (migración 0060, más la regeneración de grants si el generador la pide); función pura `creditToApply` para la vista previa; el diálogo de cobro la usa.

**Tech Stack:** Postgres/Supabase, Next.js server actions, vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-incorporacion-credito-alta-design.md`

## Global Constraints
- No aplicar nada al hospedado; las migraciones se las pasa el usuario. No correr `test:db` completo.
- Commits con los trailers `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` y `Claude-Session: https://claude.ai/code/session_01NAc2Wnx9fYh5ZFmhSSGo4e`.

## Review Focus
- Expensa sin cargar (`fee_amount` null) o sin crédito: el pago se comporta igual que hoy.
- Crédito mayor a la expensa: la primera expensa se paga con `amount = 0`, sin movimiento de caja, y el resto alcanza para la segunda.
- Doble clic o dos pestañas cobrando la misma expensa: un solo pago y el crédito se consume una sola vez.
- El socio sin onboarding o con alta no descontable: sin crédito.
- Los saldos de caja no cambian por el crédito.

### Task 1: Función pura `creditToApply`
**Files:** Create `src/lib/incorporacion/credit.ts`, `credit.test.ts`.
**Interfaces:** Produces `creditToApply(input: { fee: number | null; cash: number; available: number }): number`.
- [ ] Tests: sin fee → 0; sin crédito → 0; cash = fee → 0; cash 20000, fee 60000, disponible 40000 → 40000; disponible 100000, cash 0, fee 60000 → 60000; cash mayor que fee → 0; redondeo a 2 decimales.
- [ ] Implementar `least(available, max(fee - cash, 0))` redondeado a centavos. Ver RED y GREEN. Commit.

### Task 2: Migración 0060 (columnas + RPC)
**Files:** Create `supabase/migrations/0060_alta_credit_apply.sql`; Modify `docs/runbooks/tenancy-rollback.md` (bloque `rollback-0060`), `src/types/database.types.ts`; regenerar grants si `usage-scan.test.ts` lo exige.
- [ ] RED en la base local con un script SQL en el scratchpad: socio en_alta con tarjeta en `alta_pagada`, `alta_credit` 40000 y expensa 60000; cobrar 20000 y esperar `credit_applied` 40000, un movimiento de 20000; cobrar con crédito 100000 y `p_amount` 0 y esperar pago sin movimiento; segunda expensa consume el resto; socio sin crédito igual que antes. Debe fallar antes de la migración.
- [ ] Escribir la migración (columnas, checks, RPC con `select … for update` de la tarjeta para consumir el crédito de forma atómica). GREEN con el mismo script; rollback verificado.
- [ ] `tsc`, `usage-scan.test.ts`. Commit.

### Task 3: Acción y diálogo de cobro
**Files:** Modify `src/app/admin/finanzas/actions.ts` (+test), `src/components/admin/finanzas/payment-dialog.tsx`, `src/lib/finanzas/rules.ts` si hace falta aceptar monto 0.
**Interfaces:** Consumes `creditToApply`. `listCuotas` suma `credit_available` por socio.
- [ ] Tests RED: `registerPayment` acepta monto 0 solo cuando el socio tiene crédito suficiente; `listCuotas` devuelve `credit_available`.
- [ ] Implementar; el diálogo muestra «Crédito del alta: −$X» y propone cobrar `fee − crédito`. Commit.

### Task 4: Historial en la ficha y cierre
**Files:** Modify `src/app/admin/socios/[id]/page.tsx` (historial muestra «+ $X de crédito del alta»).
- [ ] Implementar, `tsc`, `eslint`, vitest focalizado, commit. Revisión final de la rama (un reviewer, un pase de arreglos).
