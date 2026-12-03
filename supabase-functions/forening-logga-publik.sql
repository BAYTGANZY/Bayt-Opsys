-- Föreningens logga och namn på de publika formulären (felanmälan, synpunkter, andrahand, parkering, tvättstuga, ärendestatus).
-- KÖRS FÖR HAND i Supabase SQL Editor (klistra in filens INNEHÅLL). Säker att köra om.
--
-- public_properties är vyn som anonyma besökare redan läser (id, name, address). Den får nu en fjärde kolumn, logo_data, hämtad
-- ur property_letterhead (loggan som föreningen själv laddat upp under Andrahand → Brevhuvud). Nya kolumner läggs sist, annars
-- vägrar CREATE OR REPLACE VIEW. Bara loggan blir publik — inga andra brevhuvudsfält — och bara för föreningar som själva lagt in en.
-- Utan den här filen visar formulären föreningens NAMN i stället för loggan; ingenting går sönder.
CREATE OR REPLACE VIEW public.public_properties AS
SELECT p.id, p.name, p.address, l.logo_data
FROM public.properties p
LEFT JOIN public.property_letterhead l ON l.property_id = p.id;

grant select on public.public_properties to anon, authenticated;

select 'klart' as resultat, (select count(*) from public.public_properties where logo_data is not null) as foreningar_med_logga;
