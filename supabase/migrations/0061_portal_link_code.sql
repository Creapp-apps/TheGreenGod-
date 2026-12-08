-- Portal de ingreso: el ingreso exige el código de vinculación REPROCANN (13 letras y números) de la persona.
-- Lo obtiene cada paciente en Mi Argentina, así que filtra a los curiosos. No se puede verificar contra REPROCANN:
-- se exige formato y que un mismo código no gaste dos ingresos en la ONG.
--
-- access_entries.link_code_hash: sha256 con pepper del servidor (no se guarda el código). link_code_last4: solo para
-- que el panel distinga ingresos. Ingresos anteriores quedan con NULL (el índice único ignora NULL).
-- claim_access gana p_code_hash y p_code_last4, y devuelve 'code_used' si ese código ya tiene otro dispositivo.
--
-- Reversa: bloque `rollback-0061` en docs/runbooks/tenancy-rollback.md.

begin;

alter table public.access_entries
  add column link_code_hash text check (link_code_hash is null or char_length(link_code_hash) = 64),
  add column link_code_last4 text check (link_code_last4 is null or char_length(link_code_last4) = 4);

create unique index access_entries_link_code_uq on public.access_entries (tenant_id, link_code_hash)
  where link_code_hash is not null;

drop function public.claim_access(uuid, text, text, text, text);

create function public.claim_access(
  p_tenant uuid, p_first text, p_last text, p_token_hash text, p_ip_hash text, p_code_hash text, p_code_last4 text
)
returns table (result text, seq integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg public.access_portal_config%rowtype;
  existing integer;
  next_seq integer;
  recent integer;
begin
  select * into cfg from public.access_portal_config c where c.tenant_id = p_tenant for update;
  if not found or cfg.mode = 'off' then
    return query select 'off'::text, null::integer;
    return;
  end if;
  if cfg.mode = 'locked' then
    return query select 'locked'::text, null::integer;
    return;
  end if;

  select e.seq into existing from public.access_entries e where e.tenant_id = p_tenant and e.token_hash = p_token_hash;
  if existing is not null then
    return query select 'ok'::text, existing;
    return;
  end if;

  if cfg.mode = 'paused' then
    return query select 'paused'::text, null::integer;
    return;
  end if;

  -- Un código de vinculación, un ingreso.
  if exists (select 1 from public.access_entries e where e.tenant_id = p_tenant and e.link_code_hash = p_code_hash) then
    return query select 'code_used'::text, null::integer;
    return;
  end if;

  if p_ip_hash is not null then
    select count(*) into recent from public.access_entries e
    where e.tenant_id = p_tenant and e.ip_hash = p_ip_hash and e.claimed_at > now() - interval '1 day';
    if recent >= 3 then
      return query select 'ip_limit'::text, null::integer;
      return;
    end if;
  end if;

  select s into next_seq from generate_series(1, cfg.capacity) s
  where not exists (select 1 from public.access_entries e where e.tenant_id = p_tenant and e.seq = s)
  order by s limit 1;
  if next_seq is null then
    return query select 'full'::text, null::integer;
    return;
  end if;

  insert into public.access_entries (tenant_id, seq, first_name, last_name, token_hash, ip_hash, link_code_hash, link_code_last4)
  values (p_tenant, next_seq, p_first, p_last, p_token_hash, p_ip_hash, p_code_hash, p_code_last4);
  return query select 'ok'::text, next_seq;
end;
$$;

revoke execute on function public.claim_access(uuid, text, text, text, text, text, text) from public, anon, authenticated, tenant_service;
grant execute on function public.claim_access(uuid, text, text, text, text, text, text) to service_role;

commit;
