# Marco legal REPROCANN Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Sello REPROCANN + avisos legales en toda la web/portal/ticket/PDF y dispensa sin selector (una genética, gramos del plan).
**Architecture:** módulo `src/lib/legal/legal-copy.ts` (textos) + componentes `src/components/legal/*`; regla de dispensa en `priceCartForPlan`/`crearPedido`.
**Tech Stack:** Next.js App Router, React, Tailwind (tokens pub-*), pdf-lib, vitest.
**Spec:** docs/superpowers/specs/2026-12-18-legal-reprocann-design.md

## Global Constraints
- Textos EXACTOS del spec (niveles 1–5); «el programa REPROCANN»; sin «costos operativos y de cultivo» en el ticket.
- Logos: `/reprocann/reprocann.png` (482x90) y `/reprocann/ministerio-salud.png` (209x78), blancos sobre transparente.
- Español es-AR. Next.js con cambios: leer `node_modules/next/dist/docs/` antes de tocar APIs de Next.
- No tocar admin ni migraciones. No correr test:db.

## Review Focus
1. Cliente manda varias genéticas o cantidad ≠ gramos del plan: el servidor rechaza/ignora (nunca crea orden con otra cantidad).
2. ONG sin `reprocann_registration`: el sello se ve igual, sin la línea de N.º.
3. Ticket: cada línea cabe en el ancho (≤ 26 caracteres) y el ticket legal no rompe el marcado.
4. PDF de la orden sin logo de la ONG o con titular sin DNI: no rompe.
5. Pantallas del portal/público sin aviso (test que lo exige).

### Task 1: textos legales
Files: Create `src/lib/legal/legal-copy.ts`, `src/lib/legal/legal-copy.test.ts`.
Produces: `LEGAL` = {sello, selloTitulo, pie, dispensa, aporte, comprobante(titular:{nombre,dni}) -> string[]} y `ticketLegalLines(firstName): string[]`, `selloLinea(registro?: string|null): string`.
- [ ] Test: cada texto contiene «medicinal»; ninguno dice «recreativo» sin negarlo («no»/«prohib»/«ni»); `ticketLegalLines` líneas ≤26 chars, contienen «USO SOLO MEDICINAL» y «EXCLUSIVO DEL TITULAR», no contienen «cultivo»; `selloLinea(null)` sin «inscripción» y `selloLinea("123")` con ella.
- [ ] Implementar. Commit.

### Task 2: componentes
Files: Create `src/components/legal/sello-reprocann.tsx`, `aviso-legal.tsx`, test.
Produces: `<SelloReprocann variant="barra"|"compacto" registro?>`, `<AvisoLegal nivel="pie"|"dispensa"|"aporte" className?>`; logos con `alt`.
- [ ] Test (renderToStaticMarkup): sello incluye ambos `<img>` con alt y la leyenda; `AvisoLegal nivel` renderiza el texto del nivel en `role="note"`.
- [ ] Implementar (tokens pub-*, fondo oscuro). Commit.

### Task 3: web pública
Files: Modify `src/app/(public)/layout.tsx` (barra sello bajo header + registro desde `getPublicContact`), `src/components/publico/site-footer.tsx` (sello + pie), `src/lib/site-copy/schema.ts` (`footer.legal` default suma la frase medicinal), `src/app/(public)/catalogo/page.tsx` (AvisoLegal pie).
- [ ] Test `legal-cobertura.test.ts`: lee los archivos fuente y exige `SelloReprocann`/`AvisoLegal` en layout público, footer, catálogo, layout del portal, login, dispense-chat. Commit.

### Task 4: portal del paciente
Files: Modify `src/app/paciente/layout.tsx` (sello arriba + barra inferior con pie). El layout es el mismo para el login. Commit.

### Task 5: dispensa en el servidor
Files: Modify `src/lib/paciente/orders.ts` (`priceCartForPlan`: error nuevo `una_sola_genetica` si hay más de una; exige quantity === plan.gramos), `src/app/paciente/pedido-actions.ts` (`crearPedido(strainId: string, entrega, planSlug)` arma `[{strainId, quantity: plan.gramos}]`), `src/lib/paciente/orders.test.ts`.
- [ ] Tests RED: dos genéticas -> `una_sola_genetica`; una con quantity≠gramos -> `plan_incompleto`; una con gramos exactos -> ok, total = cuota. Implementar. Commit.

### Task 6: dispensa en pantalla
Files: Modify `src/components/paciente/dispense-chat.tsx`: quitar qty/QUICK/Grams/Minus/Plus/addToCart múltiple/`PlanProgress` de reparto; en "detalle" botón «Elegir esta genética» que arma `cart=[{strainId, quantity: plan.gramos}]` y pasa a "resumen"; `crearPedido(cart[0].strainId, …)`; AvisoLegal dispensa en detalle/resumen/envío, aporte en resumen y pago; sello compacto en la franja; ticket: logos-leyenda con `ticketLegalLines`. Mensajes del bot: «Tu dispensa es de X g.».
- [ ] Verificación: tsc, test estático de que no queda `setQty`/`QUICK`. Commit.

### Task 7: PDF de la orden
Files: Modify `src/lib/paciente/order-pdf.ts`, `order-data.ts` (si hace falta DNI/registro), `order-pdf.test.ts`: franja oscura de encabezado con los logos (leídos de `public/reprocann` con fs), bloque nivel 5 con titular y nivel 4.
- [ ] Test: el PDF se genera (bytes %PDF) con y sin logo de la ONG y titular sin DNI. Commit.

### Task 8: bot
Files: Modify `src/lib/publico/chat-script.ts`: nivel 2 al final del saludo y en la respuesta de «comprar»; su test. Commit.

### Task 9: verificación
- [ ] vitest focalizado (legal, paciente, publico, orders, order-pdf), tsc, eslint de lo tocado. Revisión final de rama (1 revisor).
