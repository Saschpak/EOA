-- Claude trägt die Handynummer oder den Instagram-Namen eines Wartelisten-Eintrags ein
-- (z. B. aus einer Mail), damit der Coach im Admin direkt per WhatsApp schreiben kann.
-- Nur mit dem Claude-Schlüssel (Header x-claude-key, vom Proxy eingesetzt).
create or replace function public.claude_set_reach(p_email text, p_reach text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare w public.waitlist%rowtype;
begin
  if not public.claude_key_ok() then raise exception 'Nicht erlaubt'; end if;
  update public.waitlist set reach = left(coalesce(trim(p_reach), ''), 80)
   where email = lower(trim(p_email))
   returning * into w;
  if not found then raise exception 'Eintrag nicht gefunden'; end if;
  return json_build_object('email', w.email, 'reach', w.reach);
end;
$$;
revoke execute on function public.claude_set_reach(text, text) from public;
grant execute on function public.claude_set_reach(text, text) to anon, authenticated;
