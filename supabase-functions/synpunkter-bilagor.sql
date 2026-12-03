-- Bilagor (bilder och filer) på synpunkter från medlemmar (/lamna-synpunkt → /synpunkter).
-- KÖRS FÖR HAND i Supabase SQL Editor (klistra in filens INNEHÅLL), efter synpunkter.sql. Säker att köra om.
--
--  * member_feedback_files: en rad per bilaga. Skrivs bara av edge-funktionen submit-synpunkt (service role) —
--    ingen klientskrivning. Läsa: admin, medarbetare, styrelse i egen förening (samma regel som member_feedback).
--  * Privat bucket member-feedback. Filerna öppnas via tidsbegränsade länkar; ingen publik åtkomst.
--  * Radera: bara admin (raden följer med när synpunkten raderas — ON DELETE CASCADE). Själva filen i bucketen tas
--    inte bort av kaskaden (samma begränsning som övriga bilagor).

create table if not exists public.member_feedback_files (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.member_feedback(id) on delete cascade,
  file_path text not null,
  file_name text not null,
  file_size integer,
  created_at timestamptz not null default now()
);
create index if not exists member_feedback_files_fb_idx on public.member_feedback_files(feedback_id);

alter table public.member_feedback_files enable row level security;

drop policy if exists member_feedback_files_select on public.member_feedback_files;
create policy member_feedback_files_select on public.member_feedback_files for select to authenticated
  using (exists (
    select 1 from public.member_feedback f
    where f.id = feedback_id
      and ((select public.is_admin())
           or (public.is_styrelse() and f.property_id in (select public.my_property_ids())))
  ));

drop policy if exists member_feedback_files_admin_write on public.member_feedback_files;
create policy member_feedback_files_admin_write on public.member_feedback_files for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

do $$ begin
  if to_regprocedure('public.is_medarbetare()') is not null then
    execute 'drop policy if exists medarbetare_select on public.member_feedback_files';
    execute 'create policy medarbetare_select on public.member_feedback_files for select to authenticated using (public.is_medarbetare())';
  end if;
end $$;

revoke all on public.member_feedback_files from anon;
grant select on public.member_feedback_files to authenticated;
grant delete on public.member_feedback_files to authenticated;   -- RLS: bara admin

insert into storage.buckets (id, name, public) values ('member-feedback', 'member-feedback', false)
  on conflict (id) do update set public = false;

drop policy if exists member_feedback_files_read on storage.objects;
create policy member_feedback_files_read on storage.objects for select to authenticated
  using (
    bucket_id = 'member-feedback'
    and exists (
      select 1
      from public.member_feedback_files ff
      join public.member_feedback f on f.id = ff.feedback_id
      where ff.file_path = storage.objects.name
        and ((select public.is_admin())
             or (public.is_styrelse() and f.property_id in (select public.my_property_ids()))
             or (select public.is_medarbetare()))
    )
  );

select 'klart' as resultat,
  (select count(*) from information_schema.tables where table_schema='public' and table_name='member_feedback_files') as tabell;
