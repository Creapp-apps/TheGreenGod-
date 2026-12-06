# Portal de ingreso — Fase 1 (prototipo visual) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ruta `/portal` con el mundo 3D (A, three.js/R3F) + respaldo CSS 3D/GSAP (B), formulario premium y contador de cupos **simulado**, para aprobar el look antes de tocar backend.

**Architecture:** Lógica pura y testeable en `src/lib/portal/` (validación de nombre, layout del arco, estado de cupos, elección de tier). UI en `src/components/portal/`: un orquestador cliente con máquina de fases, el formulario HTML encima del canvas y dos escenas intercambiables con el mismo contrato de props. Ruta propia `src/app/portal/` fuera de `(public)` (sin header, footer, chat ni splash).

**Tech Stack:** Next.js 16.4 (App Router), React 19.3, `three` + `@react-three/fiber`, `gsap` (ya instalado), Tailwind 4 con tokens `pub-*`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-portal-ingreso-design.md`

## Global Constraints

- Prototipo **descartable**: sin migraciones, sin cookies, sin cambios en `src/proxy.ts`, sin Server Actions. Todo el estado es del navegador.
- Paleta: `pub-night` (#0f2a1e), `pub-night-2`, `pub-lime` (#b8f24a), `pub-on-night`, `pub-on-night-dim`, `pub-line-dark`. Sin blanco puro. Fuentes: Oswald (`--font-oswald`) para títulos, Bricolage (`--font-bricolage`) para el resto.
- Capacidad por defecto: **30**. Copy en es-AR rioplatense ("Quedan 17 de 30", "Cupo completo").
- El formulario es HTML real **encima** del canvas (nunca dentro), con `aria-live="polite"` en el contador.
- `prefers-reduced-motion`, sin WebGL o dispositivo flojo → escena B. Sin travelling con reduced-motion: solo fade.
- El canvas de A se carga con `next/dynamic` y `ssr: false`; no puede sumar peso al resto del sitio.
- Antes de codear, leer lo relevante de `node_modules/next/dist/docs/` (regla de `AGENTS.md`).
- `/portal` lleva `robots: { index: false, follow: false }`.
- No commitear salvo que el usuario lo pida (estamos en `main`: crear rama `feat/portal-ingreso` primero).

## Review Focus

- Nombre con solo espacios, con HTML (`<b>x</b>`), de 1 o 61 caracteres, con tildes/apóstrofes ("D'Ángelo", "María José") → rechazar los primeros, aceptar los últimos.
- Doble click o Enter repetido en "Entrar" → un solo ingreso gastado.
- Cupo en 0 → formulario reemplazado por "Cupo completo"; nunca `taken > capacity`.
- Pérdida del contexto WebGL a mitad de sesión o FPS bajo → cambia a B sin recargar y conserva el estado.
- Desmontar la ruta (navegar atrás) → sin timers, listeners ni contextos WebGL colgados.

---

### Task 1: Dependencias y lógica pura

**Files:**
- Modify: `package.json` (vía `pnpm add three @react-three/fiber` y `pnpm add -D @types/three`)
- Create: `src/lib/portal/names.ts`, `src/lib/portal/arc.ts`, `src/lib/portal/slots.ts`, `src/lib/portal/tier.ts`
- Test: `src/lib/portal/names.test.ts`, `arc.test.ts`, `slots.test.ts`, `tier.test.ts`

**Interfaces:**
- Produces:
  - `names.ts`: `type NameCheck = { ok: true; first: string; last: string } | { ok: false; field: "first" | "last"; message: string }`; `checkName(first: string, last: string): NameCheck`. Reglas: recortar y colapsar espacios; 2–60 caracteres; solo `\p{L}`, espacio, `'`, `-`, `.`.
  - `arc.ts`: `type OrbPos = { x: number; y: number; z: number }`; `orbArc(count: number, radius: number, spanDeg: number): OrbPos[]` — arco simétrico en x=0, `y >= 0`, `count` puntos en orden de izquierda a derecha.
  - `slots.ts`: `type SlotState = { capacity: number; taken: readonly number[] }` (`taken` = números de cupo 1..capacity); `remaining(s): number`; `claimNext(s): { state: SlotState; seq: number | null }` (`seq: null` si está lleno); `simulateOther(s: SlotState, rng: () => number): SlotState` (ocupa un cupo libre al azar; sin cambios si está lleno).
  - `tier.ts`: `type Tier = "a" | "b"`; `type TierInput = { webgl: boolean; reducedMotion: boolean; memoryGb?: number; cores?: number }`; `pickTier(i: TierInput): Tier` — `"b"` si `!webgl`, `reducedMotion`, `memoryGb <= 2` o `cores <= 2` (los opcionales solo cuentan si vienen definidos).

- [ ] **Step 1: Instalar** `pnpm add three @react-three/fiber` y `pnpm add -D @types/three`; verificar que `@react-three/fiber` acepta React 19.3 (peer `>=19 <19.4`).
- [ ] **Step 2: Escribir tests** (nombres exactos):
  - names: `acepta "María José" y "D'Ángelo"`, `colapsa espacios internos`, `rechaza solo espacios`, `rechaza HTML`, `rechaza 1 y 61 caracteres`, `reporta el campo que falla`.
  - arc: `devuelve count puntos`, `es simétrico respecto de x=0`, `ordena de izquierda a derecha`, `nunca y negativa`.
  - slots: `claimNext asigna el menor cupo libre`, `claimNext en lleno devuelve seq null y no cambia el estado`, `simulateOther nunca supera la capacidad`, `simulateOther ocupa un cupo que estaba libre`, `remaining = capacity - taken.length`.
  - tier: `a con webgl y sin restricciones`, `b sin webgl`, `b con reducedMotion`, `b con 2 GB o 2 núcleos`, `ignora memoria y núcleos indefinidos`.
- [ ] **Step 3: Correr y ver fallar:** `pnpm vitest run src/lib/portal` → FAIL (módulos inexistentes).
- [ ] **Step 4: Implementar** las cuatro funciones con las firmas de arriba; todo puro y sin dependencias de React.
- [ ] **Step 5: Correr** `pnpm vitest run src/lib/portal` → todo PASS.

---

### Task 2: Formulario, orquestador, ruta y escena B (respaldo)

**Files:**
- Create: `src/app/portal/layout.tsx`, `src/app/portal/page.tsx`
- Create: `src/components/portal/scene-types.ts`, `portal-form.tsx`, `portal-experience.tsx`, `portal-scene-fallback.tsx`
- Modify: `src/app/globals.css` (solo keyframes/clases `.portal-*` necesarias, junto a las `cta-*`)

**Interfaces:**
- Consumes: Task 1 (`checkName`, `claimNext`, `simulateOther`, `remaining`, `SlotState`, `pickTier`).
- Produces:
  - `scene-types.ts`: `type SceneProps = { capacity: number; taken: readonly number[]; claimedSeq: number | null; crossing: boolean; reducedMotion: boolean; onCrossed: () => void }` (contrato común A/B; `onCrossed` se llama una vez al terminar el avance hacia la puerta).
  - `PortalForm` props: `{ capacity: number; remaining: number; busy: boolean; onSubmit: (first: string, last: string) => void }`. Campos Nombre y Apellido, checkbox "Soy humano", botón "Entrar". Errores por campo con `checkName`. Con `remaining === 0` renderiza el estado "Cupo completo" en lugar del formulario. `busy` deshabilita todo (cubre el doble submit).
  - `PortalExperience` props: `{ capacity?: number; initialTaken?: number }` (defaults 30 y 12). Fases: `"idle" | "claiming" | "crossing" | "done"`. Cada ~4–9 s un `simulateOther` con `setTimeout` encadenado (se limpia al desmontar). Al enviar: `claimNext` → fase `crossing` → cuando la escena llama `onCrossed`, `router.push("/asociarme")`.
  - Layout de `/portal`: carga Oswald y Bricolage como el layout público, fondo `bg-pub-night`, clase `pub-root`, `metadata.robots` noindex.

- [ ] **Step 1: Layout y página** de `/portal` (server components mínimos que montan `PortalExperience`). Leer antes la doc de layouts/pages de Next 16.
- [ ] **Step 2: `PortalForm`** con react-hook-form + los mensajes de `checkName`; microinteracciones con tokens `pub-*` (foco con borde lima, checkbox animado, botón con las clases `cta-*` existentes). Sin dependencias nuevas.
- [ ] **Step 3: `PortalSceneFallback` (B):** capas con `perspective` y `translateZ` (niebla, pasillo con líneas de fuga, puerta con luz); fila de 30 orbes con CSS, los `taken` apagados con transición; `crossing` anima la puerta/escala con GSAP y llama `onCrossed` al terminar (con `reducedMotion`, solo un fade corto). Parallax por `pointermove` con `gsap.quickTo`, limpiado al desmontar (`gsap.context`).
- [ ] **Step 4: `PortalExperience`:** estado `SlotState`, fases, selección de tier con `pickTier` (por ahora siempre `"b"`; A entra en Task 3), contador "Quedan N de 30" en `aria-live="polite"`, overlay de fade final.
- [ ] **Step 5: Verificar:** `pnpm tsc --noEmit` sin errores; `pnpm dev`, abrir `/portal`: se ve B, el contador baja solo, un envío válido enciende un orbe, avanza hacia la puerta, funde y navega a `/asociarme`; doble click gasta un solo cupo; con 0 restantes se ve "Cupo completo".

---

### Task 3: Escena A (three.js / R3F) y conmutación

**Files:**
- Create: `src/components/portal/portal-scene-3d.tsx` (el canvas, solo cliente), `src/lib/portal/detect.ts` (`detectTierInput(): TierInput`, solo navegador)
- Modify: `src/components/portal/portal-experience.tsx` (import dinámico de A y elección real de tier)

**Interfaces:**
- Consumes: `SceneProps`, `orbArc`, `pickTier`.
- Produces: `PortalScene3D(props: SceneProps)` con el mismo contrato que B; `detectTierInput()` mide WebGL (`canvas.getContext("webgl2")`), `matchMedia("(prefers-reduced-motion: reduce)")`, `navigator.deviceMemory`, `navigator.hardwareConcurrency`.

- [ ] **Step 1: Escena:** pasillo con niebla verde (`<fog>` en `pub-night`), piso reflectante suave, puerta con luz volumétrica falsa (plano emisivo + sprite), arco de `capacity` orbes (`orbArc`) con material emisivo lima para libres y apagado para `taken`; el orbe `claimedSeq` pulsa antes de apagarse. Cámara con parallax por puntero; con `crossing` avanza hasta la puerta (tween de `camera.position.z`) y llama `onCrossed`. Sin modelos ni texturas externas.
- [ ] **Step 2: Presupuesto móvil:** `dpr={[1, 1.5]}`, `antialias` apagado en móvil, sin sombras, geometrías con pocos segmentos, un solo `useFrame` por escena.
- [ ] **Step 3: Conmutación a B:** en `PortalExperience`, `next/dynamic(() => import(...), { ssr: false })`; elegir tier en `useEffect` (nunca en el render: evita hidratación distinta). Escuchar `webglcontextlost` y medir FPS promedio en los primeros ~3 s (umbral 24); si falla, setear tier `"b"` conservando `taken`, `claimedSeq` y fase.
- [ ] **Step 4: Limpieza:** al desmontar, `dispose` de geometrías/materiales y `renderer.forceContextLoss()` si corresponde; sin listeners colgados.
- [ ] **Step 5: Verificar:** en el navegador, `/portal` muestra A en escritorio; forzar B con reduced-motion (DevTools) y sin WebGL (flag del navegador); la pestaña Network no carga `three` fuera de `/portal`; `pnpm tsc --noEmit` y `pnpm lint src/components/portal src/lib/portal src/app/portal` limpios; `pnpm vitest run src/lib/portal` PASS.

---

### Task 4: Revisión visual con el usuario

- [ ] **Step 1:** Levantar `pnpm dev`, tomar capturas de `/portal` (escritorio y 390 px de ancho) en A y B, en estados idle, con error de validación, "cupo completo" y a mitad del travelling.
- [ ] **Step 2:** Mostrarlas al usuario y recoger ajustes (look, ritmo, copy). Anotar en este plan qué se conserva para la Fase 2.
