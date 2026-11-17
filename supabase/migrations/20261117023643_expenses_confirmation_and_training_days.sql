-- Mensaje de confirmación editable desde Configuración + salidas (egresos) para Estadísticas.

-- 1) Mensaje de confirmación del turno. NULL = se usa el mensaje original del sistema.
--    Sin grant a anon: solo lo lee el personal autenticado (ya tiene select sobre toda la tabla).
alter table public.venue_settings
  add column confirmation_message text
  check (confirmation_message is null or char_length(btrim(confirmation_message)) between 1 and 1500);

-- 2) Salidas de dinero (proveedores, publicidad, sueldos, servicios, etc.). Solo el administrador las ve y las maneja.
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  category text not null check (category in ('proveedores', 'publicidad', 'sueldos', 'servicios', 'mantenimiento', 'impuestos', 'otros')),
  description text check (description is null or char_length(description) <= 200),
  amount numeric(12, 2) not null check (amount > 0),
  method public.payment_method not null,
  is_voided boolean not null default false,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index expenses_spent_on_idx on public.expenses (spent_on desc);
create index expenses_created_by_idx on public.expenses (created_by);
create index expenses_voided_by_idx on public.expenses (voided_by);

alter table public.expenses enable row level security;

create policy expenses_admin_read on public.expenses for select to authenticated using ((select private.is_admin()));
create policy expenses_admin_insert on public.expenses for insert to authenticated with check ((select private.is_admin()));
create policy expenses_admin_update on public.expenses for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

grant select, insert, update on public.expenses to authenticated;

-- 3) Días que se pueden elegir en el formulario de inscripción a entrenamientos (0 = lunes … 6 = domingo).
--    Por defecto están todos; el administrador quita o agrega días desde Entrenamientos > Textos.
--    Ya tiene select para anon (table-level), así que el formulario público lo lee sin cambios de permisos.
alter table public.training_settings
  add column available_days smallint[] not null default '{0,1,2,3,4,5,6}'
  check (cardinality(available_days) between 1 and 7 and available_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]);
