-- Webbnotiser (Web Push) till boende, skickade av styrelsen. Körs för hand. Säker att köra om.
-- Prenumerationer är anonyma (ingen koppling till person), skrivs bara av edge-funktionen webpush.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  trappa text,                       -- null = hela föreningen
  lang text not null default 'sv',
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);
create index if not exists push_subscriptions_property_idx on public.push_subscriptions(property_id);

create table if not exists public.push_messages (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  trappa text,                       -- null = hela föreningen
  title text not null,
  body text not null,
  translations jsonb not null default '{}'::jsonb,   -- {"en":{"title":"..","body":".."}, "ar":{..}}
  url text,
  sent_by uuid,
  sent_by_name text,
  created_at timestamptz not null default now(),
  sent_count int not null default 0,
  failed_count int not null default 0
);
create index if not exists push_messages_property_idx on public.push_messages(property_id, created_at desc);

-- VAPID-nycklar. Skapas av funktionen första gången (om inte secrets VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY är satta).
-- RLS på och ingen policy alls: bara service role (edge-funktionen) kommer åt raden.
create table if not exists public.push_config (
  id int primary key default 1 check (id = 1),
  vapid_public text not null,
  vapid_private text not null,
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
alter table public.push_messages enable row level security;
alter table public.push_config enable row level security;

revoke all on public.push_subscriptions from anon, authenticated;
revoke all on public.push_messages from anon, authenticated;
revoke all on public.push_config from anon, authenticated;
grant select on public.push_subscriptions to authenticated;   -- bara för antal; policyn nedan styr vem
grant select, delete on public.push_messages to authenticated;

-- Läsning: admin, medarbetare och styrelse i egen förening. Radering av historik: bara admin.
drop policy if exists push_subscriptions_read on public.push_subscriptions;
create policy push_subscriptions_read on public.push_subscriptions for select to authenticated
  using (
    (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'medarbetare')
    or exists (select 1 from public.styrelse_properties sp where sp.profile_id = auth.uid() and sp.property_id = push_subscriptions.property_id)
  );
drop policy if exists push_messages_read on public.push_messages;
create policy push_messages_read on public.push_messages for select to authenticated
  using (
    (select public.is_admin())
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'medarbetare')
    or exists (select 1 from public.styrelse_properties sp where sp.profile_id = auth.uid() and sp.property_id = push_messages.property_id)
  );
drop policy if exists push_messages_admin_delete on public.push_messages;
create policy push_messages_admin_delete on public.push_messages for delete to authenticated
  using ((select public.is_admin()));

select 'klart' as resultat,
       (select count(*) from information_schema.tables where table_schema='public'
          and table_name in ('push_subscriptions','push_messages','push_config')) as tabeller;
