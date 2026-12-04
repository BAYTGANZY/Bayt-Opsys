-- SMS-utskick till boende via 46elks (ersätter webbnotiserna). Körs för hand. Säker att köra om.
-- SMS är en betaltjänst som BAYT tar betalt för per förening (sms_settings.enabled är AV som standard).
-- Alla skrivningar görs av edge-funktionen `sms` (service role). Klienten läser bara:
--   * admin: alla tabeller direkt (fulla nummer, 46elks-kostnad, marginal)
--   * medarbetare/styrelse: bara via funktionerna sms_subscribers_masked() och sms_history() — aldrig fulla
--     telefonnummer och aldrig BAYT:s inköpspris. Maskningen sker i databasen, inte i gränssnittet.

create table if not exists public.sms_settings (
  property_id uuid primary key references public.properties(id) on delete cascade,
  enabled boolean not null default false,
  price_per_segment_ore int not null default 0 check (price_per_segment_ore >= 0),
  monthly_fee_ore int not null default 0 check (monthly_fee_ore >= 0),
  sender_name text check (sender_name is null or sender_name ~ '^[A-Za-z0-9]{3,11}$'),
  updated_at timestamptz not null default now()
);

create table if not exists public.sms_subscribers (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  phone text not null check (phone ~ '^\+467[0-9]{8}$'),
  trappa text,
  lang text not null default 'sv',
  status text not null default 'pending' check (status in ('pending','active','stopped')),
  source text not null default 'app' check (source in ('app','styrelsen')),
  consent_note text,
  verify_code_hash text,
  verify_expires_at timestamptz,
  verify_attempts int not null default 0,
  verify_sent_at timestamptz,
  verify_window_start timestamptz,
  verify_sent_count int not null default 0,
  unsub_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  stopped_at timestamptz
);
create unique index if not exists sms_subscribers_property_phone_uidx on public.sms_subscribers(property_id, phone);
create unique index if not exists sms_subscribers_token_uidx on public.sms_subscribers(unsub_token);

create table if not exists public.sms_messages (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  trappa text,                                  -- null = hela föreningen
  body text not null,
  translations jsonb not null default '{}'::jsonb,
  sent_by uuid,
  sent_by_name text,
  created_at timestamptz not null default now(),
  recipients int not null default 0,            -- planerat antal mottagare
  sent_count int not null default 0,
  failed_count int not null default 0,
  queued int not null default 0,
  segments_total int not null default 0,        -- delar som faktiskt skickats
  cost_ore int not null default 0,              -- 46elks kostnad (BAYT:s inköp), bara admin ser den
  price_per_segment_ore int not null default 0, -- priset när utskicket gjordes
  price_ore int not null default 0              -- vad föreningen debiteras
);
create index if not exists sms_messages_property_idx on public.sms_messages(property_id, created_at desc);

create table if not exists public.sms_outbox (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.sms_messages(id) on delete cascade,
  subscriber_id uuid,
  phone text not null,
  text text not null,
  segments int not null default 1,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts int not null default 0,
  error text,
  cost_ore int not null default 0,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz
);
create index if not exists sms_outbox_message_idx on public.sms_outbox(message_id, status);
create index if not exists sms_outbox_sent_idx on public.sms_outbox(sent_at);

-- Underlag för fakturering. Ett utskick = en rad (message_id), varje verifieringskod = en egen rad.
create table if not exists public.sms_usage (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  message_id uuid references public.sms_messages(id) on delete set null,
  kind text not null check (kind in ('utskick','verifiering')),
  sms_count int not null default 1,
  segments int not null default 0,
  cost_ore int not null default 0,
  price_ore int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists sms_usage_message_uidx on public.sms_usage(message_id);
create index if not exists sms_usage_property_idx on public.sms_usage(property_id, created_at);

alter table public.sms_settings enable row level security;
alter table public.sms_subscribers enable row level security;
alter table public.sms_messages enable row level security;
alter table public.sms_outbox enable row level security;
alter table public.sms_usage enable row level security;

revoke all on public.sms_settings, public.sms_subscribers, public.sms_messages, public.sms_outbox, public.sms_usage from anon, authenticated;
grant select, insert, update on public.sms_settings to authenticated;
grant select on public.sms_subscribers, public.sms_messages, public.sms_usage to authenticated;
-- sms_outbox: ingen åtkomst alls för klienten (innehåller nummer).

create or replace function public.sms_can_see(p_property uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select public.is_admin())
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'medarbetare')
      or exists (select 1 from public.styrelse_properties sp where sp.profile_id = auth.uid() and sp.property_id = p_property)
$$;
revoke all on function public.sms_can_see(uuid) from public, anon;
grant execute on function public.sms_can_see(uuid) to authenticated;

-- Inställningar: personal/styrelse får läsa sin förenings (pris, på/av) — skriva får bara admin.
drop policy if exists sms_settings_read on public.sms_settings;
create policy sms_settings_read on public.sms_settings for select to authenticated using (public.sms_can_see(property_id));
drop policy if exists sms_settings_admin_insert on public.sms_settings;
create policy sms_settings_admin_insert on public.sms_settings for insert to authenticated with check ((select public.is_admin()));
drop policy if exists sms_settings_admin_update on public.sms_settings;
create policy sms_settings_admin_update on public.sms_settings for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Fulla nummer, historik med inköpspris och förbrukning: bara admin direkt.
drop policy if exists sms_subscribers_admin_read on public.sms_subscribers;
create policy sms_subscribers_admin_read on public.sms_subscribers for select to authenticated using ((select public.is_admin()));
drop policy if exists sms_messages_admin_read on public.sms_messages;
create policy sms_messages_admin_read on public.sms_messages for select to authenticated using ((select public.is_admin()));
drop policy if exists sms_usage_admin_read on public.sms_usage;
create policy sms_usage_admin_read on public.sms_usage for select to authenticated using ((select public.is_admin()));

-- Maskerad lista för personal/styrelse: "+46 70•••• 67".
create or replace function public.sms_subscribers_masked(p_property uuid)
returns table (id uuid, phone_masked text, trappa text, lang text, status text, source text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sms_can_see(p_property) then raise exception 'forbidden'; end if;
  return query
    select s.id, '+46 ' || substr(s.phone, 4, 2) || '•••• ' || right(s.phone, 2), s.trappa, s.lang, s.status, s.source, s.created_at
    from public.sms_subscribers s
    where s.property_id = p_property and s.status in ('active','stopped')
    order by s.created_at desc;
end $$;
revoke all on function public.sms_subscribers_masked(uuid) from public, anon;
grant execute on function public.sms_subscribers_masked(uuid) to authenticated;

-- Historik: det föreningen debiteras (price_ore). BAYT:s inköpspris (cost_ore) visas bara för admin.
create or replace function public.sms_history(p_property uuid, p_limit int default 50)
returns table (id uuid, trappa text, body text, sent_by_name text, created_at timestamptz, recipients int, sent_count int,
               failed_count int, queued int, segments_total int, price_ore int, cost_ore int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sms_can_see(p_property) then raise exception 'forbidden'; end if;
  return query
    select m.id, m.trappa, m.body, m.sent_by_name, m.created_at, m.recipients, m.sent_count, m.failed_count, m.queued,
           m.segments_total, m.price_ore, case when public.is_admin() then m.cost_ore else null end
    from public.sms_messages m where m.property_id = p_property
    order by m.created_at desc limit greatest(1, least(p_limit, 200));
end $$;
revoke all on function public.sms_history(uuid, int) from public, anon;
grant execute on function public.sms_history(uuid, int) to authenticated;

-- Räknar om ett utskick ur kön (anropas bara av edge-funktionen med service role).
create or replace function public.sms_finalize(p_message uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m record; s int; f int; q int; seg int; cost int;
begin
  select * into m from public.sms_messages where id = p_message;
  if not found then return; end if;
  select count(*) filter (where status = 'sent'),
         count(*) filter (where status = 'failed'),
         count(*) filter (where status in ('queued','sending')),
         coalesce(sum(segments) filter (where status = 'sent'), 0),
         coalesce(sum(cost_ore) filter (where status = 'sent'), 0)
    into s, f, q, seg, cost
    from public.sms_outbox where message_id = p_message;
  update public.sms_messages
     set sent_count = s, failed_count = f, queued = q, segments_total = seg, cost_ore = cost,
         price_ore = seg * m.price_per_segment_ore
   where id = p_message;
  insert into public.sms_usage (property_id, message_id, kind, sms_count, segments, cost_ore, price_ore)
  values (m.property_id, p_message, 'utskick', s, seg, cost, seg * m.price_per_segment_ore)
  on conflict (message_id) do update
    set sms_count = excluded.sms_count, segments = excluded.segments, cost_ore = excluded.cost_ore, price_ore = excluded.price_ore;
end $$;
revoke all on function public.sms_finalize(uuid) from public, anon, authenticated;

select 'klart' as resultat,
       (select count(*) from information_schema.tables where table_schema = 'public'
          and table_name in ('sms_settings','sms_subscribers','sms_messages','sms_outbox','sms_usage')) as tabeller;
