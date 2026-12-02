#!/usr/bin/env python3
"""Einen bestätigten Kennenlerngespräch-Termin in Saschas iCloud-Kalender „PLAYBACK“ eintragen.

Nutzung: python3 claude-werkzeuge/kalender_eintragen.py 20261203T1130 Daniel --tel "+43 ..." --notiz "Kurzinfo zum Setup"
Weitere Schalter: --minuten 20 (Standard), --ersetzen (vorhandenen Eintrag überschreiben), --trocken (nur anzeigen).
Zeit in Berliner Zeit. Ein Termin zweimal eintragen ist ungefährlich (wird ohne --ersetzen abgelehnt).

- Wird nach JEDER bestätigten Terminzusage ausgeführt (zusammen mit Mail, claude_contact_log und
  claude_contact_update), damit der Termin im Kalender steht.
- Zugangsdaten setzt der Proxy als Network Secret ein. Den Kalender „PLAYBACK“ findet das Skript
  selbst über den Namen, es stehen keine IDs in diesem öffentlichen Repository.
- Der Eintrag liegt in Saschas privatem Kalender und enthält Vorname, Telefonnummer (--tel) und eine Kurznotiz
  zum Gespräch (--notiz), dazu eine Erinnerung 15 Minuten vorher. Nummer und Notiz werden nur beim Aufruf
  übergeben, im Skript und im Repository steht davon nichts. Immer --tel und --notiz mitgeben.
"""
import argparse
import datetime as dt
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kalender_belegt import calendars  # noqa: E402

TZ_BLOCK = """BEGIN:VTIMEZONE
TZID:Europe/Berlin
BEGIN:STANDARD
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
END:DAYLIGHT
END:VTIMEZONE"""


def esc(t):
    return t.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def ics(start, name, minutes, tel="", notiz=""):
    st = dt.datetime.strptime(start, "%Y%m%dT%H%M")
    en = st + dt.timedelta(minutes=minutes)
    f = lambda d: d.strftime("%Y%m%dT%H%M00")
    slug = re.sub(r"[^a-z0-9]+", "", name.lower()) or "gast"
    uid = f"pm-{slug}-{start}@saschpak.de"
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    teile = ([f"Tel. {tel}"] if tel else []) + ([notiz] if notiz else [])
    desc = f"DESCRIPTION:{esc('. '.join(teile))}\n" if teile else ""
    body = f"""BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Playback Masterclass//Kennenlerngespraech//DE
{TZ_BLOCK}
BEGIN:VEVENT
UID:{uid}
DTSTAMP:{now}
DTSTART;TZID=Europe/Berlin:{f(st)}
DTEND;TZID=Europe/Berlin:{f(en)}
SUMMARY:Kennenlerngespräch: {name}
{desc}STATUS:CONFIRMED
SEQUENCE:0
BEGIN:VALARM
TRIGGER:-PT15M
ACTION:DISPLAY
DESCRIPTION:Kennenlerngespräch in 15 Minuten
END:VALARM
END:VEVENT
END:VCALENDAR
"""
    return uid, body.replace("\n", "\r\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("start")
    ap.add_argument("name")
    ap.add_argument("--tel", default="")
    ap.add_argument("--notiz", default="")
    ap.add_argument("--minuten", type=int, default=20)
    ap.add_argument("--ersetzen", action="store_true")
    ap.add_argument("--trocken", action="store_true")
    a = ap.parse_args()
    if not re.fullmatch(r"\d{8}T\d{4}", a.start):
        sys.exit("Zeit als YYYYMMDDTHHMM angeben, z. B. 20261203T1130")
    start, name, minutes = a.start, a.name, a.minuten
    uid, body = ics(start, name, minutes, a.tel, a.notiz)
    if a.trocken:
        print(body)
        return
    cal = [url for n, url in calendars() if n.strip().upper() == "PLAYBACK"]
    if not cal:
        sys.exit("Kalender PLAYBACK nicht gefunden")
    url = cal[0].rstrip("/") + f"/{uid}.ics"
    if a.ersetzen:
        subprocess.run(["curl", "-s", "-o", "/dev/null", "-X", "DELETE", url])
    code = subprocess.run(
        ["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "-X", "PUT", url,
         "-H", "Content-Type: text/calendar; charset=utf-8", "-H", "If-None-Match: *", "--data-binary", body],
        capture_output=True, text=True).stdout
    msg = {"201": "eingetragen", "204": "eingetragen (aktualisiert)", "412": "stand schon im Kalender"}.get(code, f"FEHLER, Antwort {code}")
    print(f"{start} {name}: {msg}")
    sys.exit(0 if code in ("201", "204", "412") else 1)


if __name__ == "__main__":
    main()
