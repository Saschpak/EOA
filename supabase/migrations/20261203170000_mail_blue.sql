-- Mail-Vorlage im Blau von saschpak.de: Zeichen vor dem Namen und Knopf in Blau, Knopf rund,
-- orange Links in Mail-Texten (aus älteren Funktionen) werden beim Zusammenbauen auf Blau umgefärbt.

create or replace function public.mail_html(p_body text, p_cta_label text default null, p_cta_url text default null, p_footer text default '')
returns text
language sql
immutable
as $$
  select
    '<!doctype html><html lang="de"><body style="margin:0;padding:0;background:#f5f5f7;">'
    || '<div style="max-width:560px;margin:0 auto;padding:32px 20px;font-family:Inter,-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1f;font-size:16px;line-height:1.55;">'
    || '<p style="margin:0 0 24px;font-weight:700;font-size:15px;"><span style="color:#1f63ff;">▮</span> Playback Masterclass</p>'
    || '<div style="background:#ffffff;border-radius:12px;padding:28px 26px;">'
    || replace(replace(p_body, '#d9480f', '#1f63ff'), '#e8530f', '#1f63ff')
    || case when p_cta_url is not null then
         '<p style="margin:28px 0 8px;"><a href="' || p_cta_url || '" style="display:inline-block;background:#1f63ff;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:999px;">'
         || public.esc_html(p_cta_label) || '</a></p>'
       else '' end
    || '</div>'
    || '<p style="margin:20px 4px 0;font-size:12.5px;color:#6e6e73;line-height:1.5;">' || p_footer || '</p>'
    || '</div></body></html>';
$$;
