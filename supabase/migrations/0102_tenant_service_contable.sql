-- 0102: permisos de tenant_service regenerados desde el código (spec §6.3 y §12.2).
--
-- GENERADA por scripts/gen-tenant-service-trim.ts a partir de supabase/tests/isolation/tenant-service-grants.json.
-- No se edita a mano: se cambia el JSON y se vuelve a generar (usage-scan.test.ts y `--check` verifican que coincidan).
--
-- Regeneración completa e idempotente: borra todas las políticas tenant_service_* de public y todo privilegio de
-- tenant_service sobre tablas y vistas de public, y vuelve a dar por tabla solo los comandos del JSON, con una
-- política permisiva por comando acotada a la ONG del token (SELECT y DELETE `using`, INSERT `with check`, UPDATE
-- los dos). La política restrictiva tenant_isolation, EXECUTE de funciones y storage no cambian.
--
-- Reversa: bloque `rollback-0102` en docs/runbooks/tenancy-rollback.md.

begin;

-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- accounting_accounts: select, insert
grant select, insert on public.accounting_accounts to tenant_service;
create policy tenant_service_select on public.accounting_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.accounting_accounts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- donations: select, insert
grant select, insert on public.donations to tenant_service;
create policy tenant_service_select on public.donations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.donations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select, insert, update
grant select, insert, update on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_accounts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.finance_accounts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select, insert, update
grant select, insert, update on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_categories as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.finance_categories as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_firmas: select, insert
grant select, insert on public.lead_firmas to tenant_service;
create policy tenant_service_select on public.lead_firmas as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_firmas as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- mcp_audit: select, insert
grant select, insert on public.mcp_audit to tenant_service;
create policy tenant_service_select on public.mcp_audit as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_audit as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_connections: select, insert, update
grant select, insert, update on public.mcp_connections to tenant_service;
create policy tenant_service_select on public.mcp_connections as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_connections as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_connections as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_proposals: select, insert, update
grant select, insert, update on public.mcp_proposals to tenant_service;
create policy tenant_service_select on public.mcp_proposals as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_proposals as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_proposals as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_settings: select, insert, update
grant select, insert, update on public.mcp_settings to tenant_service;
create policy tenant_service_select on public.mcp_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_onboarding: select, insert, update
grant select, insert, update on public.member_onboarding to tenant_service;
create policy tenant_service_select on public.member_onboarding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.member_onboarding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.member_onboarding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- panel_activity: select, insert, update, delete
grant select, insert, update, delete on public.panel_activity to tenant_service;
create policy tenant_service_select on public.panel_activity as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.panel_activity as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.panel_activity as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.panel_activity as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- patient_login_codes: select, insert, update
grant select, insert, update on public.patient_login_codes to tenant_service;
create policy tenant_service_select on public.patient_login_codes as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_login_codes as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.patient_login_codes as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- patient_order_items: select, insert
grant select, insert on public.patient_order_items to tenant_service;
create policy tenant_service_select on public.patient_order_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_order_items as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- patient_orders: select, insert, update, delete
grant select, insert, update, delete on public.patient_orders to tenant_service;
create policy tenant_service_select on public.patient_orders as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_orders as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.patient_orders as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.patient_orders as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reconciliations: select, insert, delete
grant select, insert, delete on public.reconciliations to tenant_service;
create policy tenant_service_select on public.reconciliations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reconciliations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.reconciliations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- statement_imports: select, insert
grant select, insert on public.statement_imports to tenant_service;
create policy tenant_service_select on public.statement_imports as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.statement_imports as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- statement_lines: select, insert
grant select, insert on public.statement_lines to tenant_service;
create policy tenant_service_select on public.statement_lines as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.statement_lines as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

commit;
