// Prüft auf der Startseite und der Angebotsseite jede Textzeile: letzte Zeile mit nur einem Wort (Waise)
const H = require('./harness.js');
(async () => {
  const b = await H.chromium.launch();
  const T = H.T;
  T.offers = [{ id: H.uid(9001), token: 'tok-1', slug: 'daniel-test', name: 'Daniel', note: 'Danke für das gute Gespräch! Ihr habt schon ein System, das läuft. Jetzt geht es darum, es flexibler, schneller und ausfallsicher zu machen.', plan: [{ t: 'Von der Session View in die Arrangement View.', d: 'Wir bauen eure Songs so um, dass der Ablauf klar im Arrangement liegt und sich schnell anpassen lässt.' }, { t: 'Stabil und ausfallsicher.', d: 'Ein Setup mit zwei MacBooks, das im Ernstfall nahtlos weiterläuft.' }], full_price: 960, full_was: 0, full_label: '', once_price: 900, months: 6, single_price: 100, valid_until: '2026-12-07', status: 'offen', created_at: '2026-12-03T10:00:00Z' }];
  T.offer_views = T.offer_views || [];
  let total = 0;
  for (const url of ['http://localhost:8765/', 'http://localhost:8765/#angebot-daniel-test']) {
    for (const w of [1440, 1280, 1024, 768, 430, 390, 360]) {
      const p = await H.page(b, null, null, { width: w, height: 900 });
      await p.goto(url);
      await H.wait(1100);
      await p.evaluate(() => document.querySelectorAll('.landing details').forEach(d => d.open = true));
      await H.wait(150);
      const found = await p.evaluate(() => {
        const out = [];
        const sel = '.landing h1, .landing h2, .landing h3, .landing p, .landing li, .landing summary, .landing figcaption, .landing blockquote, .landing .eyebrow, .landing label, .landing .btn-ink, .landing .btn-line';
        for (const el of document.querySelectorAll(sel)) {
          if (!el.offsetParent || el.closest('.sticky-cta')) continue;
          const r = document.createRange(); r.selectNodeContents(el);
          // Zeilen über die Position der einzelnen Wörter bestimmen
          const words = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let n;
          while ((n = walker.nextNode())) {
            if (n.parentElement.closest('li, p, h1, h2, h3, summary') !== el.closest('li, p, h1, h2, h3, summary') && el.matches('li, p, summary') && n.parentElement !== el && n.parentElement.matches('ul, ol, p, li')) continue;
            const re = /\S+/g; let m;
            while ((m = re.exec(n.textContent))) {
              const rr = document.createRange(); rr.setStart(n, m.index); rr.setEnd(n, m.index + m[0].length);
              const rc = rr.getClientRects()[0];
              if (rc) words.push({ t: m[0], top: Math.round(rc.top) });
            }
          }
          if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible') out.push('ÜBERSTAND ' + el.tagName.toLowerCase() + '.' + (el.className || '') + ' "' + el.textContent.trim().slice(0, 30) + '" ' + el.scrollWidth + '>' + el.clientWidth);
          if (words.length < 3) continue;
          const lines = [];
          for (const wd of words) { const l = lines.find(x => Math.abs(x.top - wd.top) < 6); if (l) l.w.push(wd.t); else lines.push({ top: wd.top, w: [wd.t] }); }
          lines.sort((a, b) => a.top - b.top);
          if (lines.length >= 2 && lines[lines.length - 1].w.length === 1) {
            out.push(el.tagName.toLowerCase() + '.' + (el.className || '') + ' → "…' + lines[lines.length - 2].w.slice(-3).join(' ') + ' / ' + lines[lines.length - 1].w[0] + '"');
          }
        }
        return out;
      });
      const tag = url.includes('angebot') ? 'Angebot' : 'Start';
      if (found.length) { console.log(tag, w, 'px:'); found.forEach(f => console.log('   ', f)); total += found.length; }
      else console.log(tag, w, 'px: keine Waisen');
      await p.close();
    }
  }
  console.log('Summe:', total);
  await b.close();
  H.srv.close();
})();
