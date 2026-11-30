-- Interruptor para preguntar (o no) los días cómodos en el formulario de inscripción a entrenamientos.
-- Activado (por defecto) = igual que antes. Desactivado = no se piden días: se charlan en persona.
alter table public.training_settings add column ask_days boolean not null default true;

-- Misma función de alta; la única diferencia es que exige días solo cuando ask_days está activado.
create or replace function public.create_training_enrollment(
  p_pack_id uuid,
  p_billing text,
  p_student_name text,
  p_birth_date date,
  p_guardian_name text,
  p_phone text,
  p_email text,
  p_emergency text,
  p_health text,
  p_days smallint[],
  p_time text,
  p_notes text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pack public.training_packs;
  v_act public.training_activities;
  v_price numeric(12,2);
  v_student uuid;
  v_enr uuid;
  v_days smallint[];
  v_ask boolean;
begin
  select * into v_pack from public.training_packs where id = p_pack_id and is_active;
  if not found then raise exception 'pack_unavailable' using errcode = 'DC030'; end if;
  select * into v_act from public.training_activities where id = v_pack.activity_id and is_active;
  if not found then raise exception 'pack_unavailable' using errcode = 'DC030'; end if;

  select price into v_price from public.training_pack_prices where pack_id = p_pack_id and billing = p_billing;
  if v_price is null then raise exception 'billing_unavailable' using errcode = 'DC031'; end if;

  if p_phone !~ '^\+?[0-9]{8,15}$' or char_length(btrim(coalesce(p_student_name, ''))) < 2 or char_length(btrim(coalesce(p_guardian_name, ''))) < 2 then
    raise exception 'invalid_data' using errcode = 'DC032';
  end if;

  select coalesce((select ask_days from public.training_settings limit 1), true) into v_ask;
  select coalesce(array_agg(distinct d order by d), '{}') into v_days from unnest(coalesce(p_days, '{}')) d where d between 0 and 6;
  -- Si el predio no pregunta los días en el formulario, no se exige ninguno (se charlan en persona).
  if v_ask and coalesce(array_length(v_days, 1), 0) < v_pack.days_per_week then
    raise exception 'not_enough_days' using errcode = 'DC034';
  end if;

  if (select count(*) from public.training_enrollments e join public.training_students s on s.id = e.student_id
      where s.phone = p_phone and e.status = 'pending') >= 5 then
    raise exception 'too_many_pending' using errcode = 'DC033';
  end if;

  -- Mismo alumno (mismo teléfono y nombre): se reutiliza la ficha y se actualizan sus datos.
  select id into v_student from public.training_students
    where phone = p_phone and lower(btrim(full_name)) = lower(btrim(p_student_name)) limit 1;
  if v_student is null then
    insert into public.training_students (full_name, birth_date, guardian_name, phone, email, emergency_contact, health_notes)
    values (btrim(p_student_name), p_birth_date, btrim(p_guardian_name), p_phone, nullif(btrim(coalesce(p_email, '')), ''),
            nullif(btrim(coalesce(p_emergency, '')), ''), nullif(btrim(coalesce(p_health, '')), ''))
    returning id into v_student;
  else
    update public.training_students set
      birth_date = coalesce(p_birth_date, birth_date), guardian_name = btrim(p_guardian_name),
      email = coalesce(nullif(btrim(coalesce(p_email, '')), ''), email),
      emergency_contact = coalesce(nullif(btrim(coalesce(p_emergency, '')), ''), emergency_contact),
      health_notes = coalesce(nullif(btrim(coalesce(p_health, '')), ''), health_notes)
    where id = v_student;
  end if;

  insert into public.training_enrollments (student_id, pack_id, activity_name, pack_name, days_per_week, billing, price, preferred_days, preferred_time, notes)
  values (v_student, v_pack.id, v_act.name, v_pack.name, v_pack.days_per_week, p_billing, v_price, v_days,
          nullif(btrim(coalesce(p_time, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_enr;
  return v_enr;
end $$;

revoke all on function public.create_training_enrollment(uuid, text, text, date, text, text, text, text, text, smallint[], text, text) from public, anon, authenticated;
grant execute on function public.create_training_enrollment(uuid, text, text, date, text, text, text, text, text, smallint[], text, text) to service_role;
