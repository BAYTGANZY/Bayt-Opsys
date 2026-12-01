-- Tidrapport per ärende + avtal per förening (BAYT:s egen fakturering, del 1 och 2).
-- KÖRS FÖR HAND i Supabase SQL Editor (klistra in hela filens INNEHÅLL). Säker att köra om.
-- Kräver is_admin() och is_medarbetare() (finns sedan tidigare).
--
-- Principer:
--  * Tid och avtal är pengar. Admin ser och ändrar allt. Medarbetare rapporterar och ser BARA SIN EGEN tid,
--    och aldrig priser. Styrelse och entreprenör har ingen policy alls och ser ingenting.
--  * Priserna ligger i en EGEN tabell (property_contract_prices, bara admin) i stället för en vy med
--    SECURITY DEFINER — Supabase flaggar sådana vyer som kritiska, och kolumnnivåskydd går inte att göra
--    olika för admin och medarbetare.
--  * Fakturerad tid (invoice_id satt) kan varken ändras eller raderas — databasen vägrar. Rättelse sker med
--    kreditfaktura (del 3). Fakturor ska sparas i 7 år.
--  * Tabellen heter work_time_entries, INTE time_entries — den senare är de anställdas in-/utstämpling.

-- 1. Avtal (det som inte är pengar) ---------------------------------------------------------------------
create table if not exists public.property_contracts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  title text not null default 'Huvudavtal',
  scope_text text,                 -- vad som ingår i avtalet
  valid_from date not null default current_date,
  valid_to date,                   -- tom = tillsvidare
  file_path text,                  -- bilaga i bucketen property-contracts
  file_name text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_contracts_period check (valid_to is null or valid_to >= valid_from)
);
create index if not exists property_contracts_property_idx on public.property_contracts(property_id, valid_from desc);

-- 2. Priser (bara admin) --------------------------------------------------------------------------------
create table if not exists public.property_contract_prices (
  contract_id uuid primary key references public.property_contracts(id) on delete cascade,
  fixed_fee_amount numeric check (fixed_fee_amount is null or fixed_fee_amount >= 0),
  fixed_fee_period text not null default 'manad' check (fixed_fee_period in ('manad','ar')),
  hourly_rate numeric check (hourly_rate is null or hourly_rate >= 0),   -- extraarbete, exkl. moms
  vat_rate numeric not null default 25 check (vat_rate >= 0 and vat_rate <= 100),
  updated_at timestamptz not null default now()
);

alter table public.property_contracts enable row level security;
alter table public.property_contract_prices enable row level security;

drop policy if exists property_contracts_select on public.property_contracts;
create policy property_contracts_select on public.property_contracts for select to authenticated
  using ((select public.is_admin()) or (select public.is_medarbetare()));
drop policy if exists property_contracts_admin_ins on public.property_contracts;
create policy property_contracts_admin_ins on public.property_contracts for insert to authenticated
  with check ((select public.is_admin()));
drop policy if exists property_contracts_admin_upd on public.property_contracts;
create policy property_contracts_admin_upd on public.property_contracts for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists property_contracts_admin_del on public.property_contracts;
create policy property_contracts_admin_del on public.property_contracts for delete to authenticated
  using ((select public.is_admin()));

drop policy if exists property_contract_prices_admin on public.property_contract_prices;
create policy property_contract_prices_admin on public.property_contract_prices for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.property_contracts, public.property_contract_prices from anon;
grant select, insert, update, delete on public.property_contracts, public.property_contract_prices to authenticated;

-- Bilagor: privat bucket. Admin gör allt, medarbetare får läsa.
insert into storage.buckets (id, name, public) values ('property-contracts', 'property-contracts', false)
  on conflict (id) do nothing;
drop policy if exists property_contracts_files_admin on storage.objects;
create policy property_contracts_files_admin on storage.objects for all to authenticated
  using (bucket_id = 'property-contracts' and (select public.is_admin()))
  with check (bucket_id = 'property-contracts' and (select public.is_admin()));
drop policy if exists property_contracts_files_staff_read on storage.objects;
create policy property_contracts_files_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'property-contracts' and (select public.is_medarbetare()));

-- 3. Tid per ärende ---------------------------------------------------------------------------------------
create table if not exists public.work_time_entries (
  id uuid primary key default gen_random_uuid(),
  arende_kind text not null check (arende_kind in ('issue','inspection','project')),
  issue_id uuid references public.issues(id) on delete set null,
  inspection_id uuid references public.inspections(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  arende_title text,               -- ögonblicksbild, så raden överlever om ärendet försvinner
  property_id uuid not null references public.properties(id) on delete cascade,
  performed_by uuid default auth.uid() references public.profiles(id) on delete set null,
  performed_by_name text,
  performed_on date not null default current_date,
  minutes int not null check (minutes > 0 and minutes <= 1440),
  billable boolean not null default true,
  invoice_comment text,            -- texten kunden ser på fakturan
  contract_id uuid references public.property_contracts(id) on delete set null,
  invoice_id uuid,                 -- sätts av faktureringen (del 3); FK läggs då
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_time_one_arende check (num_nonnulls(issue_id, inspection_id, project_id) <= 1)
);
create index if not exists work_time_property_idx on public.work_time_entries(property_id, performed_on desc);
create index if not exists work_time_user_idx on public.work_time_entries(performed_by, performed_on desc);
create index if not exists work_time_issue_idx on public.work_time_entries(issue_id) where issue_id is not null;
create index if not exists work_time_inspection_idx on public.work_time_entries(inspection_id) where inspection_id is not null;
create index if not exists work_time_project_idx on public.work_time_entries(project_id) where project_id is not null;

-- Stämplar rader vid skapande: vem, ärendets titel/fastighet och vilket avtal som gällde den dagen.
create or replace function public.work_time_before_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text; pid uuid;
begin
  if tg_op = 'INSERT' then
    if new.issue_id is not null then
      new.arende_kind := 'issue';
      select i.title, i.property_id into t, pid from public.issues i where i.id = new.issue_id;
    elsif new.inspection_id is not null then
      new.arende_kind := 'inspection';
      select i.inspection_type::text, i.property_id into t, pid from public.inspections i where i.id = new.inspection_id;
    elsif new.project_id is not null then
      new.arende_kind := 'project';
      select p.title, p.property_id into t, pid from public.projects p where p.id = new.project_id;
    end if;
    if t is not null then new.arende_title := t; end if;
    if pid is not null then new.property_id := pid; end if;
    if new.performed_by is null then new.performed_by := auth.uid(); end if;
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into new.performed_by_name
      from public.profiles p where p.id = new.performed_by;
    select c.id into new.contract_id from public.property_contracts c
      where c.property_id = new.property_id and c.valid_from <= new.performed_on
        and (c.valid_to is null or c.valid_to >= new.performed_on)
      order by c.valid_from desc limit 1;
  else
    new.updated_at := now();
    -- Rader flyttas aldrig mellan ärenden eller personer i efterhand.
    new.arende_kind := old.arende_kind;
    new.issue_id := old.issue_id; new.inspection_id := old.inspection_id; new.project_id := old.project_id;
    new.property_id := old.property_id; new.performed_by := old.performed_by;
    new.performed_by_name := old.performed_by_name; new.arende_title := old.arende_title;
  end if;
  return new;
end $$;
drop trigger if exists work_time_before_write on public.work_time_entries;
create trigger work_time_before_write before insert or update on public.work_time_entries
  for each row execute function public.work_time_before_write();

-- Låset: fakturerad tid rörs inte. Gäller även när ett ärende eller en förening raderas (kaskad).
create or replace function public.work_time_lock()
returns trigger language plpgsql as $$
begin
  if old.invoice_id is not null then
    raise exception 'Tiden är fakturerad och kan inte ändras eller raderas. Gör en kreditfaktura i stället.'
      using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists work_time_lock on public.work_time_entries;
create trigger work_time_lock before update or delete on public.work_time_entries
  for each row execute function public.work_time_lock();

alter table public.work_time_entries enable row level security;
drop policy if exists work_time_select on public.work_time_entries;
create policy work_time_select on public.work_time_entries for select to authenticated
  using ((select public.is_admin()) or ((select public.is_medarbetare()) and performed_by = auth.uid()));
drop policy if exists work_time_insert on public.work_time_entries;
create policy work_time_insert on public.work_time_entries for insert to authenticated
  with check ((select public.is_admin()) or ((select public.is_medarbetare()) and performed_by = auth.uid()));
drop policy if exists work_time_update on public.work_time_entries;
create policy work_time_update on public.work_time_entries for update to authenticated
  using ((select public.is_admin()) or ((select public.is_medarbetare()) and performed_by = auth.uid()))
  with check ((select public.is_admin()) or ((select public.is_medarbetare()) and performed_by = auth.uid()));
-- Radera: bara admin, och bara ofakturerad tid (låset ovan). Medarbetare raderar aldrig något.
drop policy if exists work_time_delete on public.work_time_entries;
create policy work_time_delete on public.work_time_entries for delete to authenticated
  using ((select public.is_admin()));

revoke all on public.work_time_entries from anon;
grant select, insert, update, delete on public.work_time_entries to authenticated;

select 'klart' as resultat,
  (select count(*) from information_schema.tables where table_schema='public'
     and table_name in ('property_contracts','property_contract_prices','work_time_entries')) as tabeller;
