-- 0036: se retira "profiles: staff lee directorio" (Fase 2, Task 9). Spec §6.2; diferido del informe de la Fase 1.
--
-- 1) Antes, cualquier usuario del equipo (is_staff: médico y tesorería incluidos) leía TODOS los perfiles de su ONG.
--    Ahora el directorio lo lee solo el front office (Presidente y Administración, can_front_office()), que es quien
--    lo usa: la bandeja, la lista de leads, el drawer del lead (lead_drawer) y los embeds
--    assignee:profiles!leads_assigned_to_fkey / actor:profiles!lead_events_actor_id_fkey.
--    Médico, Tesorería y Paciente ven solo su propia fila ("profiles: lee el propio").
--    La restrictiva tenant_isolation sigue: nadie ve perfiles de otra ONG.
--
--    Por qué una política y no una función org_directory(): una función `security invoker` no ve más filas que las
--    que la RLS deja ver, así que igual hacía falta una política; una `security definer` agregaría una puerta más
--    (y obligaría a reescribir los embeds de PostgREST en dos consultas). Todos los que usan el directorio ya son
--    front office (lead_drawer devuelve null si no lo sos; leads/lead_events solo los lee el front office), así que
--    alcanza con acotar la política. lead_drawer no cambia.
--
-- 2) sole_active_tenant(): la única que la llama es tenant_default_fallback(), que es security definer (corre como
--    dueño). Ninguna política ni flujo de authenticated la necesita: se le quita EXECUTE a authenticated (dejaba ver a
--    cualquier usuario el UUID de la única ONG activa).
--    tenant_is_active(uuid) se mantiene para authenticated y tenant_service: current_tenant_id() es invoker y la
--    llama dentro de cada política de aislamiento. Solo devuelve un booleano de estado.
--
-- Reversa:
--   drop policy "profiles: front office lee directorio" on public.profiles;
--   create policy "profiles: staff lee directorio" on public.profiles for select to authenticated using (public.is_staff());
--   grant execute on function public.sole_active_tenant() to authenticated;

begin;

drop policy if exists "profiles: staff lee directorio" on public.profiles;

create policy "profiles: front office lee directorio" on public.profiles
  as permissive for select to authenticated
  using ((select public.can_front_office()));

revoke execute on function public.sole_active_tenant() from authenticated;

commit;
