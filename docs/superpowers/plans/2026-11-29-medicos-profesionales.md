# Médicos/Profesionales — foto, eliminar, hub de edición y selector público

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Cablear el módulo de médicos: foto de perfil recortable, Editar/Eliminar con modal consciente, detalle en pestañas (Datos/Horarios/Licencias) y selector público de profesionales en tarjetas animadas.

**Architecture:** Migración `0013` agrega `doctors.avatar_url`, bucket público `doctor-photos` y cambia `appointments.doctor_id` a `on delete cascade`. Server actions en `src/app/admin/medicos/actions.ts` (sube foto con service_role, borra con conteo previo). UI cliente con recorte por canvas propio (sin dependencias). Selector público con `motion`.

**Tech Stack:** Next.js 16 App Router, Supabase (Storage + Postgres), Tailwind v4, `motion`, vitest.

**Spec:** conversación 2026-11-29 (decisiones del usuario, ver abajo). No hay doc de diseño aparte.

## Global Constraints

- Copy en es-AR (voseo). Vacío público: `No hay profesionales disponibles en este momento.`
- Eliminar médico borra sus turnos (cascade); `reprocann_cases.doctor_id` queda `null` (ya es `on delete set null`).
- Modal de eliminación: muestra turnos futuros e históricos a perder y expedientes que quedan sin médico; confirmar exige escribir el nombre exacto del profesional.
- Público ve: foto, nombre, especialidad, matrícula, REFEPS. NO monto.
- Foto: cuadrado 512×512 WebP, bucket público `doctor-photos`, path `<doctorId>.webp`.
- Sin dependencias nuevas. Admin usa tokens `neutral-*` (tema `.admin-theme`).

## Review Focus

- Médico sin foto → iniciales como fallback (admin y público).
- Médico sin turnos → modal no muestra conteos vacíos confusos.
- Nombre de confirmación con espacios/mayúsculas distintas → no habilita el botón.
- Subir foto a médico inexistente → error, sin archivo huérfano relevante.
- Lista pública vacía → solo la leyenda.

---

### Task 1: Migración 0013

**Files:** Create `supabase/migrations/0013_doctor_photo_cascade.sql`

- [ ] `alter table public.doctors add column avatar_url text;`
- [ ] Reemplazar FK `appointments_doctor_id_fkey` por `on delete cascade`.
- [ ] Crear bucket `doctor-photos` (`public = true`) con `insert ... on conflict do nothing`.
- [ ] Aplicar con `supabase db push` y verificar columna y bucket.

### Task 2: Geometría de recorte + componente AvatarCropper

**Files:** Create `src/lib/medicos/crop.ts`, `src/lib/medicos/crop.test.ts`, `src/components/admin/medicos/avatar-cropper.tsx`

**Interfaces:**
- Produces: `cropRect(img:{w:number,h:number}, view:{size:number,zoom:number,offsetX:number,offsetY:number}) => {sx:number,sy:number,sSize:number}` y `clampOffset(...)`; `AvatarCropper({ value: string|null, onChange:(blob:Blob|null)=>void })`.

- [ ] Test: `cropRect` de imagen 1000×500, zoom 1, offset 0 → `sSize=500`, centrado (`sx=250,sy=0`); zoom 2 → `sSize=250`; offset clamped dentro de la imagen.
- [ ] Implementar `crop.ts`; componente: input file → vista circular 224px con arrastre y slider de zoom → `canvas` 512×512 → `toBlob("image/webp", .85)`.

### Task 3: Server actions de médicos

**Files:** Modify `src/app/admin/medicos/actions.ts`, `actions.test.ts`

**Interfaces:**
- Produces: `DoctorRow.avatar_url: string|null`; `getDoctorDeleteImpact(id) => {futureAppointments:number, pastAppointments:number, cases:number}|null`; `deleteDoctor(id, confirmName:string) => {ok:boolean,error?:string}`; `uploadDoctorPhoto(doctorId, formData:FormData) => {ok:boolean,url?:string,error?:string}`; `removeDoctorPhoto(id)`.

- [ ] Tests: `deleteDoctor` con nombre distinto → `{ok:false,error:"confirmacion_invalida"}` sin llamar delete; con nombre correcto → delete ejecutado.
- [ ] Implementar (service_role para delete/storage; sesión validada antes). `listDoctors`/`getDoctor` seleccionan `avatar_url`.

### Task 4: UI admin

**Files:** Create `doctor-avatar.tsx`, `delete-doctor-dialog.tsx`, `doctor-tabs.tsx`; Modify `doctors-table.tsx`, `doctor-form.tsx`, `[id]/page.tsx`, `nuevo/page.tsx`

- [ ] `DoctorAvatar({ url, name, size })` con fallback de iniciales.
- [ ] Tabla: avatar + acciones Editar (link) y Eliminar (abre dialog).
- [ ] `DeleteDoctorDialog`: carga impacto, advertencia roja, input nombre, botón deshabilitado hasta coincidir exacto (trim, case-sensitive).
- [ ] Detalle en pestañas Datos / Horarios / Licencias + botón Eliminar; alta incluye `AvatarCropper` (sube tras crear).

### Task 5: Selector público

**Files:** Create `src/components/publico/doctor-picker.tsx`; Modify `src/app/(public)/actions.ts`, `booking-flow.tsx`, `turnos/page.tsx`

- [ ] `getPublicDoctors` devuelve `avatar_url, matricula, refeps`.
- [ ] `DoctorPicker`: tarjetas `role="radio"` con foto, hover/focus eleva con aro lima y expande cápsula con matrícula/REFEPS (`motion`, respeta reduced-motion); vacío → leyenda.
- [ ] Reemplazar `<select>` y el mensaje vacío en `booking-flow.tsx`.

### Task 6: Verificación

- [ ] `npx tsc --noEmit`, `pnpm vitest run`, `pnpm lint` sin errores nuevos.
- [ ] Probar en el navegador `/admin/medicos` y `/turnos`.
