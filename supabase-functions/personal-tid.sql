-- Personal & tid: personalregister, schema, in-/utstämpling och ändringslogg.
-- KÖRS FÖR HAND i Supabase SQL Editor (säker att köra om). Kräver is_admin() (finns sedan tidigare).
--
-- Principer:
--  * Personnummer, lön m.m. ligger i `employees` och läses bara av admin — samt den anställde själv (sin egen rad).
--    Medarbetare, styrelse och entreprenör har ingen policy alls och ser ingenting.
--  * Stämpling sker via funktionerna stampla_in()/stampla_ut() med SERVERNS klocka (now()), aldrig klientens.
--  * Tidrader raderas aldrig (ingen DELETE-policy). Varje skapande/ändring loggas i time_entry_log med vem, när och varför.

-- 1. Företagsuppgifter till utskrifter (en rad) -----------------------------------------------------
create table if not exists public.staff_company (
  id int primary key default 1 check (id = 1),
  name text, org_number text, address text, postal_city text, phone text, email text,
  workplace text,            -- arbetsställe som anges i personalliggare
  logo_data text,
  updated_at timestamptz not null default now()
);
alter table public.staff_company enable row level security;
drop policy if exists staff_company_admin on public.staff_company;
create policy staff_company_admin on public.staff_company for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.staff_company from anon;
grant select, insert, update on public.staff_company to authenticated;

-- 2. Anställda ----------------------------------------------------------------------------------------
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete set null,
  full_name text not null,
  personnummer text,
  email text, phone text,
  address text, postal_code text, city text,
  employment_type text not null default 'tillsvidare'
    check (employment_type in ('tillsvidare','visstid','vikariat','provanstallning','timanstallning')),
  start_date date, end_date date, probation_months int,
  title text, duties text, workplace text,
  hours_per_week numeric,
  pay_type text not null default 'manadslon' check (pay_type in ('manadslon','timlon')),
  pay_amount numeric, pay_day text,
  vacation_days int default 25,
  notice_period text, collective_agreement text, insurance text,
  bank_account text, emergency_contact text,
  notes text,
  active boolean not null default true,
  contract_signed_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employees_profile_idx on public.employees(profile_id);

-- Vilken anställd är jag? Kopplas på inloggningen, annars på samma e-post (samma idé som kontokontinuitet).
create or replace function public.my_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select e.id from public.employees e
  where e.active and (
    e.profile_id = auth.uid()
    or (e.profile_id is null and btrim(coalesce(e.email,'')) <> ''
        and lower(btrim(e.email)) = (select lower(btrim(p.email)) from public.profiles p where p.id = auth.uid()))
  )
  order by (e.profile_id = auth.uid()) desc nulls last
  limit 1;
$$;
revoke all on function public.my_employee_id() from public, anon;
grant execute on function public.my_employee_id() to authenticated;

alter table public.employees enable row level security;
drop policy if exists employees_select on public.employees;
create policy employees_select on public.employees for select to authenticated
  using ((select public.is_admin()) or id = (select public.my_employee_id()));
drop policy if exists employees_admin_write on public.employees;
create policy employees_admin_write on public.employees for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists employees_admin_update on public.employees;
create policy employees_admin_update on public.employees for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists employees_admin_delete on public.employees;
create policy employees_admin_delete on public.employees for delete to authenticated
  using ((select public.is_admin()));
revoke all on public.employees from anon;
grant select, insert, update, delete on public.employees to authenticated;

-- 3. Schema --------------------------------------------------------------------------------------------
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  property_id uuid references public.properties(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists shifts_employee_start_idx on public.shifts(employee_id, starts_at);
create index if not exists shifts_start_idx on public.shifts(starts_at);
alter table public.shifts enable row level security;
drop policy if exists shifts_select on public.shifts;
create policy shifts_select on public.shifts for select to authenticated
  using ((select public.is_admin()) or employee_id = (select public.my_employee_id()));
drop policy if exists shifts_admin_all on public.shifts;
create policy shifts_admin_all on public.shifts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.shifts from anon;
grant select, insert, update, delete on public.shifts to authenticated;

-- 4. Tidrader ------------------------------------------------------------------------------------------
create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  shift_id uuid references public.shifts(id) on delete set null,
  property_id uuid references public.properties(id) on delete set null,
  clock_in timestamptz not null,
  clock_out timestamptz,            -- schemats sluttid när man stämplar ut på schemat, annars faktisk tid
  actual_out timestamptz,           -- när knappen faktiskt trycktes
  break_minutes int not null default 0,
  overtime_minutes int not null default 0,
  overtime_status text not null default 'ingen' check (overtime_status in ('ingen','vantar','godkand','avslagen')),
  note text,
  source text not null default 'app' check (source in ('app','admin')),
  last_edit_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists time_entries_emp_in_idx on public.time_entries(employee_id, clock_in desc);
create unique index if not exists time_entries_one_open on public.time_entries(employee_id) where clock_out is null;
alter table public.time_entries enable row level security;
drop policy if exists time_entries_select on public.time_entries;
create policy time_entries_select on public.time_entries for select to authenticated
  using ((select public.is_admin()) or employee_id = (select public.my_employee_id()));
drop policy if exists time_entries_admin_insert on public.time_entries;
create policy time_entries_admin_insert on public.time_entries for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists time_entries_admin_update on public.time_entries;
create policy time_entries_admin_update on public.time_entries for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.time_entries from anon;
grant select, insert, update on public.time_entries to authenticated;   -- medvetet INGEN delete

-- 5. Ändringslogg (append-only, skrivs bara av trigger) -----------------------------------------------
create table if not exists public.time_entry_log (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  employee_id uuid not null,
  action text not null,             -- skapad | andrad
  actor_id uuid,
  actor_name text,
  old_value jsonb, new_value jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists time_entry_log_entry_idx on public.time_entry_log(entry_id, created_at);
alter table public.time_entry_log enable row level security;
drop policy if exists time_entry_log_select on public.time_entry_log;
create policy time_entry_log_select on public.time_entry_log for select to authenticated
  using ((select public.is_admin()));
revoke all on public.time_entry_log from anon;
revoke insert, update, delete on public.time_entry_log from authenticated;
grant select on public.time_entry_log to authenticated;

create or replace function public.time_entries_log_changes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  begin
    select full_name into v_name from public.profiles where id = auth.uid();
    if tg_op = 'INSERT' then
      insert into public.time_entry_log(entry_id, employee_id, action, actor_id, actor_name, new_value)
      values (new.id, new.employee_id, 'skapad', auth.uid(), coalesce(v_name, case when new.source = 'app' then 'Anställd' else null end), to_jsonb(new));
    -- Den anställdes egen utstämpling (stampla_ut) är ingen "ändring i efterhand" — den loggas inte som en.
    elsif not (old.clock_out is null and new.clock_out is not null and new.source = 'app' and new.last_edit_reason is null)
      and (to_jsonb(old) - 'updated_at' - 'last_edit_reason') is distinct from (to_jsonb(new) - 'updated_at' - 'last_edit_reason') then
      insert into public.time_entry_log(entry_id, employee_id, action, actor_id, actor_name, old_value, new_value, reason)
      values (new.id, new.employee_id, 'andrad', auth.uid(), v_name, to_jsonb(old), to_jsonb(new), new.last_edit_reason);
    end if;
  exception when others then
    null;   -- en loggfel får aldrig stoppa själva stämplingen
  end;
  return new;
end $$;
drop trigger if exists time_entries_log_trg on public.time_entries;
create trigger time_entries_log_trg after insert or update on public.time_entries
  for each row execute function public.time_entries_log_changes();

-- 6. Stämpla in / ut (servertid) -------------------------------------------------------------------------
create or replace function public.stampla_in(p_property uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_shift record; v_id uuid;
begin
  v_emp := public.my_employee_id();
  if v_emp is null then raise exception 'Ditt konto är inte kopplat till någon anställd. Be admin lägga in dig under Personal.'; end if;
  if exists (select 1 from public.time_entries where employee_id = v_emp and clock_out is null) then
    raise exception 'Du är redan instämplad.';
  end if;
  select s.id, s.property_id into v_shift from public.shifts s
   where s.employee_id = v_emp and now() between s.starts_at - interval '2 hours' and s.ends_at
   order by abs(extract(epoch from (s.starts_at - now()))) limit 1;
  insert into public.time_entries(employee_id, shift_id, property_id, clock_in, source)
  values (v_emp, v_shift.id, coalesce(p_property, v_shift.property_id), now(), 'app')
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;

create or replace function public.stampla_ut(p_overtime_minutes int default 0, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_emp uuid; e record; sh record; v_now timestamptz := now(); v_out timestamptz; v_worked numeric; v_break int; v_ot int;
begin
  v_emp := public.my_employee_id();
  if v_emp is null then raise exception 'Ditt konto är inte kopplat till någon anställd.'; end if;
  select * into e from public.time_entries where employee_id = v_emp and clock_out is null for update;
  if not found then raise exception 'Du är inte instämplad.'; end if;
  v_ot := greatest(0, least(coalesce(p_overtime_minutes, 0), 600));
  if v_ot > 0 and btrim(coalesce(p_note, '')) = '' then raise exception 'Skriv en notering om övertiden.'; end if;
  v_out := v_now;
  if e.shift_id is not null then
    select * into sh from public.shifts where id = e.shift_id;
    -- På schemat (senast 15 min före sluttid och framåt) räknas utstämplingen som schemats sluttid.
    if found and v_now >= sh.ends_at - interval '15 minutes' then v_out := sh.ends_at; end if;
  end if;
  if v_out < e.clock_in then v_out := e.clock_in; end if;
  v_worked := extract(epoch from (v_out - e.clock_in)) / 60;
  v_break := case when v_worked > 300 then 30 else 0 end;   -- 30 min rast på pass över 5 timmar
  update public.time_entries set
    clock_out = v_out, actual_out = v_now, break_minutes = v_break,
    overtime_minutes = v_ot,
    overtime_status = case when v_ot > 0 then 'vantar' else 'ingen' end,
    note = nullif(btrim(coalesce(p_note, '')), ''),
    updated_at = now()
  where id = e.id;
  return jsonb_build_object('id', e.id, 'clock_out', v_out);
end $$;
revoke all on function public.stampla_in(uuid), public.stampla_ut(int, text) from public, anon;
grant execute on function public.stampla_in(uuid), public.stampla_ut(int, text) to authenticated;

-- 7. Kontroll: ska visa de fem tabellerna och två funktionerna
select (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('staff_company','employees','shifts','time_entries','time_entry_log')) as tabeller,
       (select count(*) from pg_proc where proname in ('stampla_in','stampla_ut','my_employee_id')) as funktioner;
