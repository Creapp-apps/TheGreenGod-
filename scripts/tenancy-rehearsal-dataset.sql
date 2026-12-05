-- Datos de prueba de The Green God para ensayar la migración multi-ONG y su reversa (SOLO base local).
-- Se cargan en el esquema de 0025 (antes de tenancy): sin tenant_id. Ids fijos para poder comparar.
-- Lo usa scripts/rollback-tenancy-rehearsal.sh.
begin;

-- usuarios: handle_new_user (0024) les crea el perfil 'paciente'; después se ajusta el rol
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'presidencia@ensayo.local', '{"provider": "email"}', '{"full_name": "Presidencia Ensayo"}', now(), now()),
  ('a0000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'tesoreria@ensayo.local', '{"provider": "email"}', '{"full_name": "Tesorería Ensayo"}', now(), now());
update public.profiles set role = 'presidente' where id = 'a0000000-0000-4000-8000-000000000001';
update public.profiles set role = 'tesoreria' where id = 'a0000000-0000-4000-8000-000000000002';

insert into public.contacts (id, display_name, phone, email) values
  ('c0000000-0000-4000-8000-000000000001', 'Ana Ensayo', '+5491100000001', 'ana@ensayo.local'),
  ('c0000000-0000-4000-8000-000000000002', 'Beto Ensayo', '+5491100000002', null),
  ('c0000000-0000-4000-8000-000000000003', 'Caro Ensayo', null, 'caro@ensayo.local');

insert into public.leads (id, contact_id, status, channel_source, dni, assigned_to) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'calificado', 'whatsapp', '30111222', 'a0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'nuevo', 'web', null, null);
insert into public.lead_events (lead_id, actor_id, kind, data) values
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'status', '{"to": "calificado"}');

insert into public.conversations (id, channel, external_id, contact_name, lead_id, contact_id) values
  ('e0000000-0000-4000-8000-000000000001', 'whatsapp', '5491100000001', 'Ana', 'd0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001');
insert into public.messages (conversation_id, direction, external_id, text) values
  ('e0000000-0000-4000-8000-000000000001', 'in', 'wamid.ensayo.1', 'Hola'),
  ('e0000000-0000-4000-8000-000000000001', 'out', 'wamid.ensayo.2', '¡Hola! ¿En qué te ayudo?');
insert into public.asociacion_borradores (conversation_id, data) values
  ('e0000000-0000-4000-8000-000000000001', '{"dni": "30111222"}');

insert into public.members (id, contact_id, first_name, last_name, dni, origin, source_lead_id, fee_amount, fee_period) values
  ('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Ana', 'Ensayo', '30111222', 'lead', 'd0000000-0000-4000-8000-000000000001', 5000, 'mensual'),
  ('f0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000003', 'Caro', 'Ensayo', '30333444', 'directa', null, 5000, 'mensual');
update public.leads set status = 'socio', converted_member_id = 'f0000000-0000-4000-8000-000000000001'
where id = 'd0000000-0000-4000-8000-000000000001';
insert into public.consents (contact_id, kind, text_version) values
  ('c0000000-0000-4000-8000-000000000001', 'datos_salud', 'v1');

insert into public.doctors (id, full_name, matricula, avatar_url) values
  ('b0000000-0000-4000-8000-000000000001', 'Dra. Ensayo', 'MN 1',
   'http://127.0.0.1:54321/storage/v1/object/public/doctor-photos/dra-ensayo.jpg');
insert into public.doctor_availability (doctor_id, weekday, start_time, end_time) values
  ('b0000000-0000-4000-8000-000000000001', 1, '09:00', '12:00');
insert into public.doctor_time_off (doctor_id, date, reason) values
  ('b0000000-0000-4000-8000-000000000001', '2027-01-02', 'vacaciones');
insert into public.appointments (id, doctor_id, contact_id, lead_id, member_id, starts_at, ends_at, status) values
  ('a1000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'd0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
   '2027-01-04 12:00+00', '2027-01-04 12:20+00', 'confirmado');
insert into public.reprocann_cases (id, contact_id, member_id, doctor_id, appointment_id, status) values
  ('a2000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'consulta');
insert into public.case_events (case_id, type, from_status, to_status) values
  ('a2000000-0000-4000-8000-000000000001', 'cambio_estado', 'nuevo', 'consulta');

insert into public.strains (id, slug, name, type, image_url, published) values
  ('a3000000-0000-4000-8000-000000000001', 'ensayo-kush', 'Ensayo Kush', 'indica',
   'http://127.0.0.1:54321/storage/v1/object/public/strain-images/ensayo-kush.png', true);
-- tickets con la secuencia global (como antes de 0028): quedan 1 y 2 (o los siguientes de la secuencia)
insert into public.dispensations (member_id, member_name, member_dni, strain_id, strain_name, quantity, dispensed_by) values
  ('f0000000-0000-4000-8000-000000000001', 'Ana Ensayo', '30111222', 'a3000000-0000-4000-8000-000000000001', 'Ensayo Kush', 5, 'a0000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000002', 'Caro Ensayo', '30333444', 'a3000000-0000-4000-8000-000000000001', 'Ensayo Kush', 10, 'a0000000-0000-4000-8000-000000000001');

insert into public.business_settings (key, value) values
  ('landing_media', '{"hero": "http://127.0.0.1:54321/storage/v1/object/public/landing-media/hero.jpg", "gallery": ["http://127.0.0.1:54321/storage/v1/object/public/landing-media/g1.jpg"]}'),
  ('time_zone', '"America/Argentina/Buenos_Aires"');

insert into public.org_documents (doc_key, file_path, file_name, mime, size_bytes, uploaded_by) values
  ('estatuto', 'estatuto/estatuto.pdf', 'estatuto.pdf', 'application/pdf', 1234, 'a0000000-0000-4000-8000-000000000001');

insert into public.public_submissions (kind, ip_hash) values ('asociacion', 'hash-ensayo');

-- finanzas: un cobro de cuota y una compra de insumos (las cuentas y categorías vienen de las migraciones)
insert into public.finance_movements (id, account_id, kind, amount, category_id, description, member_id, created_by)
select 'a4000000-0000-4000-8000-000000000001', a.id, 'ingreso', 5000, c.id, 'Cuota 2026-12', 'f0000000-0000-4000-8000-000000000001',
       'a0000000-0000-4000-8000-000000000002'
from public.finance_accounts a, public.finance_categories c
where a.kind = 'efectivo' and c.kind = 'ingreso' and c.name = 'Cuotas de socios';
insert into public.member_payments (member_id, period, amount, movement_id, created_by) values
  ('f0000000-0000-4000-8000-000000000001', '2026-12', 5000, 'a4000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');

insert into public.suppliers (id, name) values ('a5000000-0000-4000-8000-000000000001', 'Proveedor Ensayo');
insert into public.supplies (id, name, unit) values ('a6000000-0000-4000-8000-000000000001', 'Frascos ensayo', 'unidad');
insert into public.finance_movements (id, account_id, kind, amount, category_id, description, created_by)
select 'a4000000-0000-4000-8000-000000000002', a.id, 'egreso', 1500, c.id, 'Compra de insumos', 'a0000000-0000-4000-8000-000000000002'
from public.finance_accounts a, public.finance_categories c
where a.kind = 'banco' and c.kind = 'egreso' and c.name = 'Insumos';
insert into public.purchases (id, supplier_id, account_id, total, receipt_path, movement_id, created_by)
select 'a7000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', a.id, 1500,
       'compras/factura-ensayo.pdf', 'a4000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002'
from public.finance_accounts a where a.kind = 'banco';
insert into public.purchase_items (purchase_id, supply_id, quantity, unit_price) values
  ('a7000000-0000-4000-8000-000000000001', 'a6000000-0000-4000-8000-000000000001', 10, 150);
insert into public.stock_movements (supply_id, quantity, reason, purchase_id, created_by) values
  ('a6000000-0000-4000-8000-000000000001', 10, 'compra', 'a7000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');

commit;
