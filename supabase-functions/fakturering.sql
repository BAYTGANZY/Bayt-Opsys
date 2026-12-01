-- Fakturering (del 3): egna fakturor med fria rader, automatisk uträkning och löpande fakturanummer.
-- KÖRS FÖR HAND i Supabase SQL Editor (klistra in filens INNEHÅLL), EFTER tidrapport-avtal.sql. Säker att köra om.
--
-- Principer:
--  * Bara admin ser och skriver fakturor (RLS). Medarbetare, styrelse och entreprenör har ingen policy.
--  * Ett UTKAST har inget nummer och kan ändras/raderas. Numret delas ut först när fakturan UTFÄRDAS
--    (issue_invoice) — under lås, så numren blir löpande utan luckor.
--  * En utfärdad faktura kan aldrig ändras eller raderas (trigger, gäller även kaskad). Rättelse = kreditfaktura
--    (credit_invoice), som får eget nummer. Fakturor ska sparas i 7 år.
--  * Summor räknas om i databasen när fakturan utfärdas — klientens siffror är bara förhandsvisning.

-- 1. Inställningar (en rad) ---------------------------------------------------------------------------------
create table if not exists public.invoice_settings (
  id int primary key default 1 check (id = 1),
  next_number bigint not null default 20224934,   -- fortsätter från Billflip (senast 20224933)
  payment_days int not null default 30 check (payment_days between 0 and 365),
  f_tax boolean not null default true,            -- godkänd för F-skatt
  vat_reg_no text,                                -- momsregistreringsnummer (SE…01)
  bankgiro text,
  plusgiro text,
  payment_note text,                              -- t.ex. dröjsmålsränta
  footer_text text,
  updated_at timestamptz not null default now()
);
insert into public.invoice_settings (id) values (1) on conflict (id) do nothing;

-- 2. Fakturor och rader ---------------------------------------------------------------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  number bigint unique,                           -- null = utkast
  kind text not null default 'faktura' check (kind in ('faktura','kredit')),
  credit_of uuid references public.invoices(id) on delete restrict,
  status text not null default 'utkast' check (status in ('utkast','utfardad')),
  property_id uuid references public.properties(id) on delete set null,
  customer_name text not null default '',
  customer_org text, customer_address text, customer_postal_city text, customer_email text,
  customer_ref text,                              -- "Er referens"
  our_ref text,
  invoice_date date not null default current_date,
  due_date date not null default current_date + 30,
  intro_text text,
  net numeric(14,2) not null default 0,
  vat numeric(14,2) not null default 0,
  gross numeric(14,2) not null default 0,
  sent_at timestamptz, sent_to text,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  issued_by uuid references public.profiles(id) on delete set null,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists invoices_property_idx on public.invoices(property_id, invoice_date desc);

create table if not exists public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  position int not null default 0,
  description text not null default '',
  quantity numeric(14,3) not null default 1,
  unit text not null default 'st',
  unit_price numeric(14,2) not null default 0,
  vat_rate numeric(5,2) not null default 25 check (vat_rate >= 0 and vat_rate <= 100),
  time_entry_ids uuid[] not null default '{}',    -- tidrader som raden bygger på (låses när fakturan utfärdas)
  created_at timestamptz not null default now()
);
create index if not exists invoice_lines_invoice_idx on public.invoice_lines(invoice_id, position);

-- Tidraderna pekar nu på fakturan. RESTRICT: en faktura med tid går inte att radera.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'work_time_invoice_fk') then
    alter table public.work_time_entries
      add constraint work_time_invoice_fk foreign key (invoice_id) references public.invoices(id) on delete restrict;
  end if;
end $$;

-- 3. Lås: utfärdade fakturor och deras rader rörs inte ----------------------------------------------------------
create or replace function public.invoice_lock() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'utfardad' then raise exception 'Utfärdade fakturor kan inte raderas. Gör en kreditfaktura.' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.status = 'utfardad' then
    -- Enda tillåtna ändring: markera som skickad.
    if (to_jsonb(new) - 'sent_at' - 'sent_to' - 'updated_at') is distinct from (to_jsonb(old) - 'sent_at' - 'sent_to' - 'updated_at') then
      raise exception 'Utfärdade fakturor kan inte ändras. Gör en kreditfaktura.' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists invoice_lock on public.invoices;
create trigger invoice_lock before update or delete on public.invoices for each row execute function public.invoice_lock();

create or replace function public.invoice_lines_lock() returns trigger language plpgsql as $$
declare st text; iid uuid;
begin
  iid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
  select status into st from public.invoices where id = iid;
  -- st är null när fakturan själv håller på att raderas (kaskad från ett utkast) — då är det tillåtet.
  if st = 'utfardad' then raise exception 'Fakturan är utfärdad och kan inte ändras. Gör en kreditfaktura.' using errcode = 'P0001'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists invoice_lines_lock on public.invoice_lines;
create trigger invoice_lines_lock before insert or update or delete on public.invoice_lines for each row execute function public.invoice_lines_lock();

-- 4. RLS: bara admin ----------------------------------------------------------------------------------------------
alter table public.invoice_settings enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
drop policy if exists invoice_settings_admin on public.invoice_settings;
create policy invoice_settings_admin on public.invoice_settings for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists invoices_admin on public.invoices;
create policy invoices_admin on public.invoices for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists invoice_lines_admin on public.invoice_lines;
create policy invoice_lines_admin on public.invoice_lines for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
revoke all on public.invoice_settings, public.invoices, public.invoice_lines from anon;
grant select, insert, update, delete on public.invoice_settings, public.invoices, public.invoice_lines to authenticated;

-- 5. Utfärda: räkna om, dela ut nästa nummer, lås tiden --------------------------------------------------------
create or replace function public.invoice_recalc(p_id uuid) returns void language plpgsql as $$
declare n numeric(14,2); v numeric(14,2);
begin
  select coalesce(sum(round(l.quantity * l.unit_price, 2)), 0),
         coalesce(sum(round(round(l.quantity * l.unit_price, 2) * l.vat_rate / 100, 2)), 0)
    into n, v from public.invoice_lines l where l.invoice_id = p_id;
  update public.invoices set net = n, vat = v, gross = n + v where id = p_id;
end $$;

create or replace function public.issue_invoice(p_id uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare inv public.invoices; num bigint; ids uuid[]; busy int;
begin
  if not (select public.is_admin()) then raise exception 'Bara admin kan utfärda fakturor.' using errcode = 'P0001'; end if;
  select * into inv from public.invoices where id = p_id for update;
  if not found then raise exception 'Fakturan finns inte.' using errcode = 'P0001'; end if;
  if inv.status = 'utfardad' then raise exception 'Fakturan är redan utfärdad.' using errcode = 'P0001'; end if;
  if btrim(inv.customer_name) = '' then raise exception 'Fakturan saknar kund.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.invoice_lines where invoice_id = p_id) then raise exception 'Fakturan saknar rader.' using errcode = 'P0001'; end if;

  select coalesce(array_agg(t), '{}') into ids from (select unnest(time_entry_ids) t from public.invoice_lines where invoice_id = p_id) x;
  select count(*) into busy from public.work_time_entries where id = any(ids) and invoice_id is not null;
  if busy > 0 then raise exception 'Någon av tidraderna är redan fakturerad. Ta bort dem från fakturan.' using errcode = 'P0001'; end if;

  perform public.invoice_recalc(p_id);
  -- Nummer under lås: ingen annan kan få samma, och inget nummer går förlorat om något ovan misslyckas.
  update public.invoice_settings set next_number = next_number + 1, updated_at = now() where id = 1 returning next_number - 1 into num;
  update public.invoices set number = num, status = 'utfardad', issued_by = auth.uid(), issued_at = now() where id = p_id;
  update public.work_time_entries set invoice_id = p_id where id = any(ids);
  return num;
end $$;
revoke all on function public.issue_invoice(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid) to authenticated;

-- Kreditfaktura: en spegelvänd kopia med eget nummer. Originalet och tiden förblir låsta.
create or replace function public.credit_invoice(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv public.invoices; nid uuid; num bigint;
begin
  if not (select public.is_admin()) then raise exception 'Bara admin kan kreditera.' using errcode = 'P0001'; end if;
  select * into inv from public.invoices where id = p_id;
  if not found or inv.status <> 'utfardad' or inv.kind <> 'faktura' then raise exception 'Bara utfärdade fakturor kan krediteras.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.invoices where credit_of = p_id) then raise exception 'Fakturan är redan krediterad.' using errcode = 'P0001'; end if;
  insert into public.invoices (kind, credit_of, status, property_id, customer_name, customer_org, customer_address, customer_postal_city,
      customer_email, customer_ref, our_ref, invoice_date, due_date, intro_text, created_by)
    values ('kredit', p_id, 'utkast', inv.property_id, inv.customer_name, inv.customer_org, inv.customer_address, inv.customer_postal_city,
      inv.customer_email, inv.customer_ref, inv.our_ref, current_date, current_date, 'Kredit avser faktura ' || inv.number, auth.uid())
    returning id into nid;
  insert into public.invoice_lines (invoice_id, position, description, quantity, unit, unit_price, vat_rate)
    select nid, position, description, -quantity, unit, unit_price, vat_rate from public.invoice_lines where invoice_id = p_id;
  perform public.invoice_recalc(nid);
  update public.invoice_settings set next_number = next_number + 1, updated_at = now() where id = 1 returning next_number - 1 into num;
  update public.invoices set number = num, status = 'utfardad', issued_by = auth.uid(), issued_at = now() where id = nid;
  return nid;
end $$;
revoke all on function public.credit_invoice(uuid) from public, anon;
grant execute on function public.credit_invoice(uuid) to authenticated;

select 'klart' as resultat,
  (select count(*) from information_schema.tables where table_schema='public' and table_name in ('invoice_settings','invoices','invoice_lines')) as tabeller,
  (select next_number from public.invoice_settings where id = 1) as nasta_fakturanummer;
