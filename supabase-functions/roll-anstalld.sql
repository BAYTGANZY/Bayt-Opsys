-- Rollen ANSTÄLLD — ett konto som bara får stämpla in och ut (/stampla). Ingen meny, inget annat i plattformen.
-- Körs för hand i Supabase → SQL Editor. Går bra att köra om. Rör inget som finns.
alter type public.user_role add value if not exists 'anstalld';
select 'klart' as resultat;
