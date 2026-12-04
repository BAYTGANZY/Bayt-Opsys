-- Digitalt godkännande av anställningsavtal i stämpelappen (enkel bekräftelse, inte BankID).
-- Admin skickar avtalet till appen; den anställde ser villkoren och trycker "Jag godkänner".
-- Ändras villkoren efter godkännandet nollställs godkännandet automatiskt (den anställde får godkänna igen).
-- Utskrift och underskrift för hand fungerar som förut (contract_signed_at). Säker att köra om.
alter table public.employees add column if not exists contract_sent_at timestamptz;
alter table public.employees add column if not exists contract_accepted_at timestamptz;
alter table public.employees add column if not exists contract_accepted_prev_at timestamptz;

-- Den anställde godkänner sitt eget avtal. Servertid, ingen skrivrätt på tabellen behövs.
create or replace function public.stampla_godkann_avtal()
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  eid uuid := public.my_employee_id();
  ts timestamptz := now();
  n int;
begin
  if eid is null then raise exception 'Ditt konto är inte kopplat till någon anställd.'; end if;
  update public.employees
     set contract_accepted_at = ts
   where id = eid and contract_sent_at is not null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Inget avtal är skickat till dig ännu.'; end if;
  return ts;
end $$;
revoke all on function public.stampla_godkann_avtal() from public, anon;
grant execute on function public.stampla_godkann_avtal() to authenticated;

-- Ändrade villkor upphäver ett tidigare godkännande.
create or replace function public.employees_void_acceptance()
returns trigger language plpgsql as $$
begin
  if old.contract_accepted_at is not null and new.contract_accepted_at is not distinct from old.contract_accepted_at
     and (new.full_name, new.personnummer, new.address, new.postal_code, new.city, new.employment_type,
          new.start_date, new.end_date, new.probation_months, new.title, new.duties, new.workplace,
          new.hours_per_week, new.pay_type, new.pay_amount, new.pay_day, new.vacation_days::text,
          new.notice_period, new.collective_agreement, new.insurance, new.contract_notes)
     is distinct from
         (old.full_name, old.personnummer, old.address, old.postal_code, old.city, old.employment_type,
          old.start_date, old.end_date, old.probation_months, old.title, old.duties, old.workplace,
          old.hours_per_week, old.pay_type, old.pay_amount, old.pay_day, old.vacation_days::text,
          old.notice_period, old.collective_agreement, old.insurance, old.contract_notes)
  then
    new.contract_accepted_prev_at := old.contract_accepted_at;
    new.contract_accepted_at := null;
  end if;
  return new;
end $$;
drop trigger if exists employees_void_acceptance on public.employees;
create trigger employees_void_acceptance before update on public.employees
  for each row execute function public.employees_void_acceptance();

select 'klart' as resultat,
       exists (select 1 from information_schema.columns where table_schema='public' and table_name='employees' and column_name='contract_accepted_at') as kolumner,
       exists (select 1 from pg_proc where proname='stampla_godkann_avtal') as funktion;
