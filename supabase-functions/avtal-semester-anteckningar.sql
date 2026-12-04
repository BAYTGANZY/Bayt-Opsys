-- Semesterdagar blir fritext (t.ex. "25 dagar" eller "Enligt kollektivavtal") och nytt fält
-- "Anteckningar till avtalet" som skrivs ut i avtalet och syns för den anställde i /stampla.
-- Säker att köra om.
do $$
begin
  if (select data_type from information_schema.columns
       where table_schema = 'public' and table_name = 'employees' and column_name = 'vacation_days') <> 'text' then
    alter table public.employees alter column vacation_days drop default;
    alter table public.employees alter column vacation_days type text using vacation_days::text;
    alter table public.employees alter column vacation_days set default '25';
  end if;
end $$;

alter table public.employees add column if not exists contract_notes text;

select 'klart' as resultat,
       (select data_type from information_schema.columns where table_schema='public' and table_name='employees' and column_name='vacation_days') as semester_typ,
       exists (select 1 from information_schema.columns where table_schema='public' and table_name='employees' and column_name='contract_notes') as anteckningsfalt;
