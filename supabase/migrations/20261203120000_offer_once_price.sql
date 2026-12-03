-- Angebote: eigener Preis bei Einmalzahlung (once_price, 0 = gleicher Preis wie insgesamt) und
-- eigene Anzahl Raten pro Angebot (months, 0 = Vorgabe offerMonths aus config.js).
-- Beispiel: 960 € in 6 Raten à 160 € oder einmalig 900 €.

alter table public.offers add column if not exists once_price integer not null default 0 check (once_price >= 0);
alter table public.offers add column if not exists months integer not null default 0 check (months between 0 and 12);

-- Öffentliche Angebotsseite: zusätzlich once_price, months und pay_mode (für die Dankes-Seite)
create or replace function public.offer_get(p_token text, p_device text default '')
returns json
language plpgsql
security definer
set search_path = public
as $$
declare o public.offers;
begin
  select * into o from public.offers where id = public.offer_find(p_token);
  if not found then return null; end if;
  if coalesce(auth.uid()::text, '') = '' then
    if o.viewed_at is null then
      update public.offers set viewed_at = now() where id = o.id;
    end if;
    if not exists (select 1 from public.offer_views v where v.offer_id = o.id and v.at > now() - interval '30 minutes') then
      insert into public.offer_views (offer_id, device)
      values (o.id, case when p_device in ('mobil', 'desktop') then p_device else '' end);
    end if;
  end if;
  return json_build_object(
    'name', o.name, 'note', o.note, 'plan', o.plan,
    'full_price', o.full_price, 'full_was', o.full_was, 'full_label', o.full_label,
    'once_price', o.once_price, 'months', o.months,
    'single_price', o.single_price, 'valid_until', o.valid_until,
    'status', o.status, 'pay_mode', o.pay_mode, 'expired', public.offer_expired(o), 'created_at', o.created_at
  );
end;
$$;
revoke execute on function public.offer_get(text, text) from public;
grant execute on function public.offer_get(text, text) to anon, authenticated;

-- Claude legt Angebote an: neue Parameter am Ende, alte Funktion ersetzen (sonst zwei Überladungen)
drop function if exists public.claude_offer_save(text, text, text, jsonb, integer, integer, text, integer, date);
create or replace function public.claude_offer_save(
  p_email text, p_name text, p_note text, p_plan jsonb,
  p_full_price integer, p_full_was integer, p_full_label text,
  p_single_price integer, p_valid_until date,
  p_once_price integer default 0, p_months integer default 0)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare w public.waitlist; o public.offers;
begin
  if not public.claude_key_ok() then raise exception 'Nicht erlaubt'; end if;
  select * into w from public.waitlist where email = lower(trim(p_email)) limit 1;
  select * into o from public.offers
   where (w.id is not null and waitlist_id = w.id) or email = lower(trim(p_email))
   order by created_at desc limit 1;
  if found and o.status <> 'offen' then raise exception 'Angebot wurde schon beantwortet'; end if;
  if found then
    update public.offers set name = coalesce(p_name, ''), note = coalesce(p_note, ''), plan = coalesce(p_plan, '[]'::jsonb),
      full_price = coalesce(p_full_price, 0), full_was = coalesce(p_full_was, 0), full_label = coalesce(p_full_label, ''),
      once_price = coalesce(p_once_price, 0), months = coalesce(p_months, 0),
      single_price = coalesce(p_single_price, 0), valid_until = p_valid_until, updated_at = now(),
      waitlist_id = coalesce(waitlist_id, w.id)
     where id = o.id returning * into o;
  else
    insert into public.offers (waitlist_id, email, name, note, plan, full_price, full_was, full_label, once_price, months, single_price, valid_until)
    values (w.id, lower(trim(p_email)), coalesce(p_name, ''), coalesce(p_note, ''), coalesce(p_plan, '[]'::jsonb),
            coalesce(p_full_price, 0), coalesce(p_full_was, 0), coalesce(p_full_label, ''),
            coalesce(p_once_price, 0), coalesce(p_months, 0), coalesce(p_single_price, 0), p_valid_until)
    returning * into o;
  end if;
  return json_build_object('token', o.token, 'slug', o.slug, 'status', o.status, 'waitlist', w.id is not null);
end;
$$;
revoke execute on function public.claude_offer_save(text, text, text, jsonb, integer, integer, text, integer, date, integer, integer) from public;
grant execute on function public.claude_offer_save(text, text, text, jsonb, integer, integer, text, integer, date, integer, integer) to anon, authenticated;
