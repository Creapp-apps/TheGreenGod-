-- Detalle de un lead (+ historial, consentimientos y staff asignable) en UNA sola
-- consulta. Antes el panel hacía 4-5 idas y vueltas secuenciales a la base; con la
-- latencia a Supabase (~300 ms cada una) el drawer tardaba más de un segundo.
-- SECURITY INVOKER: respeta RLS. Solo devuelve datos si quien llama tiene perfil de staff.

create or replace function public.lead_drawer(p_lead_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select case
    when not exists (select 1 from public.profiles where id = auth.uid()) then null
    else jsonb_build_object(
      'detail', (
        select jsonb_build_object(
          'id', l.id,
          'status', l.status,
          'classification', l.classification,
          'channel_source', l.channel_source,
          'created_at', l.created_at,
          'contact_id', l.contact_id,
          'notes', l.notes,
          'converted_member_id', l.converted_member_id,
          'codigo_vinculacion', l.codigo_vinculacion,
          'numero_tramite', l.numero_tramite,
          'dni', l.dni,
          'edad', l.edad,
          'domicilio', l.domicilio,
          'localidad', l.localidad,
          'provincia', l.provincia,
          'medico_tratante', l.medico_tratante,
          'medico_matricula', l.medico_matricula,
          'diagnostico', l.diagnostico,
          'dj_firma', l.dj_firma,
          'dj_firmada_at', l.dj_firmada_at,
          'dj_version', l.dj_version,
          'contact', case when c.id is not null then
            jsonb_build_object('display_name', c.display_name, 'phone', c.phone, 'email', c.email) end,
          'assignee', case when p.id is not null then
            jsonb_build_object('id', p.id, 'full_name', p.full_name) end,
          'consents', coalesce((
            select jsonb_agg(jsonb_build_object('kind', k.kind, 'accepted_at', k.accepted_at) order by k.accepted_at)
            from public.consents k where k.contact_id = l.contact_id
          ), '[]'::jsonb),
          'events', coalesce((
            select jsonb_agg(jsonb_build_object(
              'kind', e.kind, 'data', e.data, 'created_at', e.created_at,
              'actor', case when a.id is not null then jsonb_build_object('full_name', a.full_name) end
            ) order by e.created_at)
            from public.lead_events e left join public.profiles a on a.id = e.actor_id
            where e.lead_id = l.id
          ), '[]'::jsonb)
        )
        from public.leads l
        left join public.contacts c on c.id = l.contact_id
        left join public.profiles p on p.id = l.assigned_to
        where l.id = p_lead_id
      ),
      'users', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.profiles u
      ), '[]'::jsonb)
    )
  end;
$$;

grant execute on function public.lead_drawer(uuid) to authenticated;
