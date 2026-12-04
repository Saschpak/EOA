/* Playback Masterclass – Schüleransicht und Admin-Bereich */
(function () {
"use strict";

const sb = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- Datum und Zeit ---------- */
const WD = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MON = ["JAN", "FEB", "MÄR", "APR", "MAI", "JUN", "JUL", "AUG", "SEP", "OKT", "NOV", "DEZ"];
const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const today = () => iso(new Date());
const pd = s => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
const fmt = s => { const d = pd(s); return d.getDate() + "." + (d.getMonth() + 1) + "."; };
const fmtY = s => fmt(s) + pd(s).getFullYear();
const fmtTs = ts => { const d = new Date(ts); return { date: iso(d), time: String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"), wd: WD[d.getDay()] }; };
const mmss = t => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
const parseDur = s => { const m = /^(\d{1,3}):([0-5]\d)$/.exec(String(s).trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; };
const lines = s => String(s || "").split("\n").map(x => x.trim()).filter(Boolean);
const firstName = n => (n || "").trim().split(/\s+/)[0] || "";
const wlName = w => (w.full_name || "").trim() || w.email;
// Instagram-Name oder Handynummer -> Link zu Instagram bzw. WhatsApp
const reachLink = r => {
  r = (r || "").trim(); if (!r) return "";
  const digits = r.replace(/[^\d+]/g, "");
  if (/^\+?\d{7,}$/.test(digits) && !/[a-z_]/i.test(r.replace(/^@/, ""))) {
    let n = digits.replace(/^\+/, ""); if (n.startsWith("00")) n = n.slice(2); else if (digits.startsWith("0")) n = "49" + n.slice(1);
    return `<a href="https://wa.me/${n}" target="_blank" rel="noopener">WhatsApp ${esc(r)}</a>`;
  }
  const h = r.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?].*$/, "");
  return /^[\w.]{1,30}$/.test(h) ? `<a href="https://instagram.com/${h}" target="_blank" rel="noopener">Instagram @${esc(h)}</a>` : esc(r);
};

const LOCK = '<svg class="lock" viewBox="0 0 12 14" aria-hidden="true"><rect x="1" y="6" width="10" height="7.5" rx="1.5" fill="currentColor"/><path d="M3.3 6V4.2a2.7 2.7 0 0 1 5.4 0V6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

/* ---------- Zustand ---------- */
const S = {
  session: null, me: null, D: null, view: "start", authView: "login",
  ui: { tab: "home", user: null, viewMod: null, lesson: null, editLesson: null, confirm: null, editNews: null, recovery: false, msg: {} }
};

/* ---------- Meldungen ---------- */
let toastT;
/* Admin merkt sich, wo du zuletzt warst (Reiter, Filter, geöffneter Schüler, Scroll-Position) */
const ADMIN_UI_KEY = "pc-admin-ui", ADMIN_UI_FIELDS = ["tab", "user", "wlFilter", "wlOpen", "statRange", "funnelSrc"];
try { const saved = JSON.parse(localStorage.getItem(ADMIN_UI_KEY) || "{}"); ADMIN_UI_FIELDS.forEach(k => { if (saved[k] != null) S.ui[k] = saved[k]; }); } catch (e) { /* egal */ }
let adminScrollRestore = null;
try { const y = sessionStorage.getItem("pc-admin-scroll"); if (y) adminScrollRestore = +y; } catch (e) { /* egal */ }
function saveAdminUi() {
  if (S.view !== "admin") return;
  try { const o = {}; ADMIN_UI_FIELDS.forEach(k => { o[k] = S.ui[k] == null ? null : S.ui[k]; }); localStorage.setItem(ADMIN_UI_KEY, JSON.stringify(o)); } catch (e) { /* egal */ }
}
window.addEventListener("pagehide", () => { try { if (S.view === "admin") sessionStorage.setItem("pc-admin-scroll", String(window.scrollY)); else sessionStorage.removeItem("pc-admin-scroll"); } catch (e) { /* egal */ } });

function toast(text, err) {
  const t = $("#toast"); t.textContent = text; t.className = "toast" + (err ? " err" : ""); t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, err ? 7000 : 3500);
}
function errText(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login credentials/i.test(m)) return "E-Mail oder Passwort stimmt nicht.";
  if (/Email not confirmed/i.test(m)) return "Bitte bestätige zuerst deine E-Mail-Adresse über den Link in der Mail.";
  if (/User already registered/i.test(m)) return "Für diese E-Mail-Adresse gibt es schon ein Konto. Melde dich an oder setze dein Passwort zurück.";
  if (/Password should be at least/i.test(m)) return "Das Passwort muss mindestens 6 Zeichen haben.";
  if (/rate limit|too many/i.test(m)) return "Zu viele Versuche in kurzer Zeit. Bitte warte ein paar Minuten.";
  if (/duplicate key/i.test(m)) return "Dieser Eintrag existiert schon.";
  return "Das hat nicht geklappt: " + m;
}
async function run(p, ok) {
  const res = await p;
  if (res && res.error) { toast(errText(res.error), true); return null; }
  if (ok) toast(ok);
  return res || {};
}

/* ---------- Daten laden ---------- */
async function load() {
  const q = (t, sel, ord) => { let x = sb.from(t).select(sel || "*"); if (ord) ord.forEach(o => { x = x.order(o[0], { ascending: o[1] !== false }); }); return x; };
  const [mods, lessons, files, prog, unl, sess, book, ques, news] = await Promise.all([
    q("modules", "*", [["position"], ["created_at"]]),
    q("lessons", "*", [["position"], ["created_at"]]),
    q("lesson_files", "*", [["created_at"]]),
    q("lesson_progress"),
    q("module_unlocks"),
    q("sessions", "*, session_tasks(*)", [["held_on", false], ["created_at", false]]),
    q("bookings", "*", [["starts_at"]]),
    q("questions", "*", [["created_at", false]]),
    q("news", "*", [["published_at", false]])
  ]);
  const all = [mods, lessons, files, prog, unl, sess, book, ques, news];
  const bad = all.find(r => r.error);
  if (bad) throw bad.error;
  const D = {
    modules: mods.data, lessons: lessons.data, files: files.data, progress: prog.data, unlocks: unl.data,
    sessions: sess.data.map(s => ({ ...s, session_tasks: (s.session_tasks || []).sort((a, b) => a.position - b.position) })),
    bookings: book.data, questions: ques.data, news: news.data, profiles: [], invites: []
  };
  if (S.me.role === "coach") {
    const [pr, inv, wl] = await Promise.all([q("profiles", "*", [["created_at"]]), q("invites", "*", [["created_at"]]), q("waitlist", "*", [["created_at"], ["id"]])]);
    for (const r of [pr, inv, wl]) if (r.error) throw r.error;
    D.profiles = pr.data; D.invites = inv.data; D.waitlist = wl.data;
    const vs = await q("visit_stats", "*", [["day"]]);
    D.visits = vs.error ? [] : vs.data;
    const hs = await q("stat_hourly", "*", [["hour"]]);
    D.hourly = hs.error ? null : hs.data;
    const fs = await q("funnel_stats", "*", [["day"]]);
    D.funnel = fs.error ? null : fs.data;
    const [of, ev, mlAll, ov] = await Promise.all([q("offers", "*", [["created_at"]]), q("contact_events", "*", [["at"]]), q("mail_log", "id,created_at,kind,to_email,subject,status", [["created_at"]]), q("offer_views", "*", [["at"]])]);
    D.offerViews = ov.error ? null : ov.data;
    D.events = ev.error ? [] : ev.data; D.mailLogAll = mlAll.error ? [] : mlAll.data.filter(m => m.kind !== "coach_info");
    D.offers = of.error ? null : of.data;
    const eb = await sb.rpc("waitlist_early_bird_slots");
    D.ebSlots = eb.error ? 3 : eb.data;
    const [ml, mr] = await Promise.all([sb.rpc("mail_log_status"), sb.rpc("mail_ready")]);
    D.mailLog = ml.error ? null : ml.data; D.mailReady = mr.error ? null : mr.data;
  }
  const sl = await q("slots", "*", [["starts_at"]]);
  D.slots = sl.error ? [] : sl.data;
  const dl = await q("downloads", "*", [["category"], ["position"], ["created_at", false]]);
  D.downloads = dl.error ? [] : dl.data;
  if (S.me.role === "coach") { const lg = await q("download_log", "download_id,user_id,at", [["at"]]); D.dlLog = lg.error ? [] : lg.data; }
  S.D = D;
}
async function refreshMe() {
  // Wird die Sitzung gerade erneuert (z. B. nach dem Aufwachen des Handys), schickt supabase-js
  // die Anfrage kurz ohne Anmeldung. Dann kommt "kein Profil" zurück, obwohl es eins gibt.
  // Deshalb: Sitzung prüfen und ein paar Mal neu versuchen, bevor wir "Kein Zugang" zeigen.
  S.meLoading = true;
  try {
    for (let i = 0; i < 6; i++) {
      const { data: sd } = await sb.auth.getSession();
      const uid = sd && sd.session ? sd.session.user.id : S.session && S.session.user.id;
      if (!uid) { S.me = null; return; }
      const { data, error } = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (error) throw error;
      if (data) {
        S.me = data;
        if (data.role === "coach") { try { localStorage.setItem("pc-notrack", "1"); } catch (e) { /* egal */ } }
        return;
      }
      await new Promise(r => setTimeout(r, 250 * (i + 1)));
    }
    S.me = null;
  } finally { S.meLoading = false; }
}
async function reload() {
  try { await refreshMe(); if (S.me) await load(); render(); }
  catch (e) { toast(errText(e), true); }
}

/* ---------- Abgeleitete Werte ---------- */
const modsSorted = () => S.D.modules;
const lessonsOf = m => S.D.lessons.filter(l => l.module_id === m.id);
const allLessons = () => modsSorted().flatMap(m => lessonsOf(m));
const getLesson = id => S.D.lessons.find(l => l.id === id);
const modOf = l => S.D.modules.find(m => m.id === l.module_id);
const modIndex = m => modsSorted().indexOf(m);
const sessionsOf = uid => S.D.sessions.filter(s => s.user_id === uid);
const progressOf = uid => new Set(S.D.progress.filter(p => p.user_id === uid).map(p => p.lesson_id));
const bookingsOf = uid => S.D.bookings.filter(b => b.user_id === uid && (b.status === "booked" || b.status === "requested"));
const upcomingOf = uid => bookingsOf(uid).filter(b => new Date(b.starts_at) >= new Date(Date.now() - 2 * 3600e3));
const BOOK_AHEAD = 48 * 3600e3, CANCEL_AHEAD = 24 * 3600e3;
const freeSlots = () => (S.D.slots || []).filter(x => !x.booking_id && new Date(x.starts_at).getTime() > Date.now() + BOOK_AHEAD);
const dayKey = ts => iso(new Date(ts));
const dayLabel = ts => { const d = new Date(ts); return WD[d.getDay()].slice(0, 2) + ", " + d.getDate() + "." + (d.getMonth() + 1) + "."; };
const leftFor = p => p.package_total - sessionsOf(p.id).length - upcomingOf(p.id).length;
const profileName = id => { const p = S.D.profiles.find(x => x.id === id); return p ? (p.full_name || p.email) : (id === S.me.id ? (S.me.full_name || S.me.email) : "Gelöschter Schüler"); };

function access(p, m) {
  if (p.role === "coach") return { ok: true, why: "Als Coach alles frei" };
  if (!p.course_access) return { ok: false, why: "Kein Kurszugang", long: "Der Videokurs ist für dich noch nicht freigeschaltet." };
  if (accessExpired(p)) return { ok: false, why: "Zugang abgelaufen", long: "Dein Zugang zum Videokurs ist am " + fmtY(accessUntil(p)) + " abgelaufen." };
  if (S.D.unlocks.some(u => u.user_id === p.id && u.module_id === m.id)) return { ok: true, why: "Von dir freigeschaltet", manual: true };
  if (m.drip_type === "now") return { ok: true, why: "Sofort frei" };
  if (m.drip_type === "days") {
    const d = addDays(p.started_at, m.drip_value);
    return d <= today() ? { ok: true, why: "Frei seit " + fmt(d) } : { ok: false, why: "Ab " + fmt(d), long: "Wird am " + fmt(d) + " freigeschaltet." };
  }
  if (m.drip_type === "sessions") {
    const k = sessionsOf(p.id).length, n = m.drip_value;
    return k >= n ? { ok: true, why: "Frei nach " + n + " 1:1s" } : { ok: false, why: "Nach dem " + n + ". 1:1", long: "Wird nach deinem " + n + ". 1:1 freigeschaltet. Noch " + (n - k) + " " + (n - k === 1 ? "Session" : "Sessions") + "." };
  }
  return { ok: false, why: "Schaltet dein Coach frei", long: "Dieses Modul schaltet dein Coach für dich frei." };
}
const openFor = (p, m) => access(p, m).ok;
function nextLessonFor(p) {
  const done = progressOf(p.id);
  const av = allLessons().filter(l => openFor(p, modOf(l)));
  return { lesson: av.find(l => !done.has(l.id)) || av[av.length - 1] || null, allDone: av.length > 0 && av.every(l => done.has(l.id)) };
}
function progressHTML(p) {
  const total = allLessons().length, done = allLessons().filter(l => progressOf(p.id).has(l.id)).length;
  const pct = total ? Math.round(done / total * 100) : 0;
  return `<div class="progress"><div class="progress-top"><span class="muted">${done} von ${total} Lektionen</span><b class="mono">${pct}%</b></div><div class="track"><i style="width:${pct}%"></i></div></div>`;
}
const pctFor = p => { const t = allLessons().length; return t ? Math.round(allLessons().filter(l => progressOf(p.id).has(l.id)).length / t * 100) : 0; };

/* ---------- Laufzeit und Zeitplan ---------- */
const addMonths = (s, n) => { const d = pd(s); d.setMonth(d.getMonth() + n); return iso(d); };
// Ab wann läuft die Uhr? Ab Beitritt, aber nicht vor dem Kursstart (außer mit Frühzugang)
const effStart = p => { const cs = CONFIG.courseStart ? iso(new Date(CONFIG.courseStart)) : ""; return cs && !p.early_access && p.started_at < cs ? cs : p.started_at; };
const accessUntil = p => p.access_until || addMonths(effStart(p), CONFIG.accessMonths || 12);
const accessExpired = p => p.role !== "coach" && accessUntil(p) < today();
const monthsLeftText = p => { const d = Math.round((pd(accessUntil(p)) - pd(today())) / 864e5); if (d < 0) return "abgelaufen"; if (d <= 31) return d === 0 ? "läuft heute ab" : `noch ${d} Tag${d === 1 ? "" : "e"}`; const m = Math.round(d / 30.44); return `noch ${m} Monat${m === 1 ? "" : "e"}`; };
function paceOf(p) {
  const months = CONFIG.coachingMonths || 4, st = effStart(p);
  if (st > today()) return { pre: true, text: "startet am " + fmtY(st) };
  const days = (pd(today()) - pd(st)) / 864e5, total = months * 30.44, frac = Math.min(1, days / total);
  const week = Math.min(Math.ceil(total / 7), Math.max(1, Math.ceil((days + 1) / 7))), weeks = Math.ceil(total / 7);
  const used = sessionsOf(p.id).length, booked = upcomingOf(p.id).length, expS = Math.floor(p.package_total * frac + 0.0001);
  const sBehind = Math.max(0, expS - used - booked);
  const expPct = Math.round(frac * 100), pc = pctFor(p), cBehind = Math.max(0, expPct - pc);
  const tag = (lvl, t) => `<span class="${lvl === 0 ? "ok-tag" : lvl === 1 ? "muted-tag" : "err-tag"}">${t}</span>`;
  return {
    week, weeks, done: frac >= 1, expS, expPct, used, booked, pc,
    sTag: p.package_total ? tag(sBehind === 0 ? 0 : sBehind === 1 ? 1 : 2, sBehind === 0 ? "im Plan" : sBehind + " hinter Plan") : "",
    cTag: p.course_access && allLessons().length ? tag(cBehind <= 15 ? 0 : cBehind <= 35 ? 1 : 2, cBehind <= 15 ? "im Plan" : cBehind <= 35 ? "etwas hinter Plan" : "hinter Plan") : ""
  };
}

/* ---------- Startseite mit Warteliste (nicht eingeloggt) ---------- */
const WL_KEY = "pc-waitlist-token";
const wlGet = () => { try { return localStorage.getItem(WL_KEY); } catch (e) { return null; } };
const wlSet = t => { try { localStorage.setItem(WL_KEY, t); } catch (e) { /* egal */ } };
// Genaue Nummer erst ab dieser Position zeigen (kleine Zahlen wirken nach „hier ist nichts los“)
const giftHero = () => !!(CONFIG.giftFile && CONFIG.giftHero !== false);
const showPlace = n => !!CONFIG.waitlistShowPlaceFrom && n != null && n >= CONFIG.waitlistShowPlaceFrom;
// Statt der genauen Nummer: "zu den ersten 10", "zu den ersten 20" …
const placeBucket = n => Math.max(10, Math.ceil((n || 1) / 10) * 10);
const placeLink = t => location.origin + location.pathname + "#platz-" + t;

/* Besucherzählung: ohne Cookies, nur Tag, Quelle, Gerätetyp */
function visitSource() {
  const q = new URLSearchParams(location.search);
  const p = q.get("von") || q.get("utm_source");
  if (p) return p;
  let host = "";
  try { host = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch (e) { host = ""; }
  if (!host || host === location.hostname) return "direkt";
  const map = [[/instagram/, "instagram"], [/facebook|fb\./, "facebook"], [/tiktok/, "tiktok"], [/youtube|youtu\.be/, "youtube"], [/google\./, "google"], [/linktr\.ee/, "linktree"], [/saschpak\.de$/, "saschpak.de"], [/t\.co$|twitter|x\.com/, "x"]];
  const m = map.find(([re]) => re.test(host));
  return m ? m[1] : host;
}
const noTrack = () => { try { return !!localStorage.getItem("pc-notrack"); } catch (e) { return false; } };
let tracked = false;
function trackVisit() {
  if (tracked || S.preview) return;
  tracked = true;
  try { if (localStorage.getItem("pc-notrack")) return; } catch (e) { /* egal */ }
  S.src = visitSource();
  const device = (window.matchMedia && matchMedia("(max-width: 760px)").matches) || /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "mobil" : "desktop";
  sb.rpc("track_visit", { p_source: S.src, p_device: device }).then(() => {}, () => {});
  S.funnel = { device, sent: {} };
  setTimeout(() => step("zeit_10s"), 10000);
  setTimeout(() => step("zeit_30s"), 30000);
  window.addEventListener("scroll", () => {
    if (!document.body.classList.contains("is-landing")) return;
    const r = (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight;
    if (r >= .5) step("scroll_50");
    if (r >= .9) step("scroll_90");
  }, { passive: true });
}
/* Anonyme Schritt-Zählung: jeder Schritt höchstens einmal pro Seitenaufruf */
function step(name) {
  const f = S.funnel;
  if (!f || f.sent[name] || S.session) return;
  f.sent[name] = true;
  sb.rpc("track_step", { p_step: name, p_source: S.src, p_device: f.device }).then(() => {}, () => {});
}
let funnelObs;
function setupFunnel() {
  if (!S.funnel) return;
  if (funnelObs) funnelObs.disconnect();
  if ("IntersectionObserver" in window) {
    funnelObs = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) step(e.target.dataset.step); }), { threshold: .5 });
    document.querySelectorAll("[data-step]").forEach(el => funnelObs.observe(el));
  }
  const v = $(".hero-video"); if (v) v.addEventListener("play", () => step("video"), { once: true });
  const form = $("form[data-f=waitlist]");
  if (form) { const t = () => step("tippen"); form.addEventListener("focusin", t, { once: true }); form.addEventListener("input", t, { once: true }); }
  const m = $(".mods-toggle"); if (m) m.addEventListener("toggle", () => { if (m.open) step("module"); });
  document.querySelectorAll(".faq details").forEach(d => d.addEventListener("toggle", () => { if (d.open) step("faq"); }));
}

async function loadLanding() {
  const token = S.ui.wlToken || wlGet();
  const [st, me] = await Promise.all([
    sb.rpc("waitlist_stats"),
    token ? sb.rpc("waitlist_status", { p_token: token }) : Promise.resolve({ data: null })
  ]);
  S.wl = { stats: st.data || { waiting: 0, invited: 0 }, me: me.data || null, token: me.data ? token : null };
}

let stickyObs;
function setupSticky() {
  if (stickyObs) { stickyObs.disconnect(); stickyObs = null; }
  const bar = $("#stickyCta"), hero = $("#hero"), wl = $("#warteliste"), fin = $(".final-cta");
  if (!bar || !hero || !wl || !("IntersectionObserver" in window)) return;
  const vis = { hero: true, wl: false, fin: false };
  stickyObs = new IntersectionObserver(es => {
    es.forEach(e => { vis[e.target === hero ? "hero" : e.target === fin ? "fin" : "wl"] = e.isIntersecting; });
    const show = !vis.hero && !vis.wl && !vis.fin;
    bar.classList.toggle("show", show); bar.setAttribute("aria-hidden", String(!show));
    const a = bar.querySelector("a"); if (a) a.tabIndex = show ? 0 : -1;
  }, { threshold: 0 });
  stickyObs.observe(hero); stickyObs.observe(wl); if (fin) stickyObs.observe(fin);
}

function spotsInfo() {
  const st = (S.wl && S.wl.stats) || {}, n = CONFIG.waitlistSpots, taken = Math.min(n, st.invited || 0);
  return { n, taken, free: n - taken };
}
function spotsMeter() {
  const { n, taken, free } = spotsInfo();
  return `<div class="spots-box">
    <p class="spots-big">${free > 0 ? `Noch <b>${free}</b> von ${n} Plätzen frei` : CONFIG.round2Text ? "Runde 1 ist ausgebucht" : `Alle ${n} Plätze vergeben`}</p>
    <div class="spots" role="img" aria-label="${taken} von ${n} Teilnehmerplätzen vergeben" style="--n:${n}">${Array.from({ length: n }, (_, i) => `<i class="${i < taken ? "taken" : ""}"></i>`).join("")}</div>
    <p class="spots-cap">${free > 0 ? `${taken ? `${taken} ${taken === 1 ? "Platz ist" : "Plätze sind"} schon vergeben. ` : ""}${esc(CONFIG.launchText || "")}` : (CONFIG.round2Text ? `Alle ${n} Plätze in Runde 1 sind vergeben. ${esc(CONFIG.round2Text)}` : `Alle ${n} Teilnehmerplätze sind vergeben. Trag dich trotzdem ein, du rückst nach, wenn jemand abspringt.`)}</p></div>`;
}

function roundText() {
  const st = (S.wl && S.wl.stats) || {};
  const n = CONFIG.waitlistSpots, free = Math.max(0, n - (st.invited || 0));
  let t = `Nur ${n} Teilnehmerplätze in der ersten Runde. ${esc(CONFIG.launchText)} Die Warteliste ist der erste Schritt: Ich melde mich in der Reihenfolge der Einträge für ein kostenloses Kennenlerngespräch.`;
  if (CONFIG.earlyBirdBonus && st.early_bird_slots != null && st.early_bird_left > 0)
    t += ` Die ersten Buchungen bekommen ${esc(CONFIG.earlyBirdBonus)} dazu.`;
  return t;
}
const pubPrice = () => CONFIG.showPrice !== false;
const ebShort = () => pubPrice() ? "zahlen " + ebText() : "bekommen einen Early-Bird-Rabatt";
const ebActive = () => { const st = (S.wl && S.wl.stats) || {}; return !!(CONFIG.earlyBirdPriceHeadline && st.early_bird_slots != null && st.early_bird_left > 0); };
function inviteExtra(eb) {
  const bill = CONFIG.inviteBillingNote || "Die Rechnung schicke ich dir in den nächsten Tagen separat per Mail.";
  if (!eb || !ebText()) return bill;
  return bill + " Du gehörst zu den Early-Birds: Du zahlst " + ebText() + "." + (CONFIG.earlyBirdExtraSessions ? " " + CONFIG.earlyBirdExtraSessions + " zusätzliche 1:1-Session" + (CONFIG.earlyBirdExtraSessions > 1 ? "s sind" : " ist") + " schon in deinem Paket." : "");
}
function ebText() {
  const parts = [CONFIG.earlyBirdDeal, CONFIG.earlyBirdBonus && "plus " + CONFIG.earlyBirdBonus].filter(Boolean);
  return parts.join(" ");
}
function priceBlock() {
  if (!pubPrice()) {
    const st = (S.wl && S.wl.stats) || {};
    return `<h2 class="big" style="margin-top:12px">Was kostet&nbsp;das?</h2><p class="price-sub" style="font-size:var(--t-m)">${esc(CONFIG.priceHiddenText || "")}</p>
      ${ebActive() ? `<p class="eb-line"><span class="eb-tag">Early-Bird</span><span>Für die ersten Buchungen gibt es einen Early-Bird-Rabatt.</span></p>` : ""}`;
  }
  const st = (S.wl && S.wl.stats) || {};
  if (ebActive()) return `<div class="price" style="margin-top:12px"><s>${esc(CONFIG.earlyBirdPriceWas)}</s>${esc(CONFIG.earlyBirdPriceHeadline)}<small>${esc(CONFIG.priceHeadlineNote || "").split(" · ").join("<br>")}</small></div>
      <p class="eb-line"><span class="eb-tag">Early-Bird</span><span>Für die ersten Buchungen: <b>${esc(CONFIG.earlyBirdDeal)}</b>.</span></p>
      ${CONFIG.priceDetail ? `<p class="price-sub">${esc(CONFIG.priceDetail)}</p>` : ""}`;
  return `<div class="price" style="margin-top:12px">ab ${esc(CONFIG.priceHeadline)}<small>${esc(CONFIG.priceHeadlineNote || "").split(" · ").join("<br>")}</small></div>${CONFIG.priceDetail ? `<p class="price-sub">${esc(CONFIG.priceDetail)}</p>` : ""}`;
}

function landingExtras() {
  const pv = S.preview;
  const pains = CONFIG.painPoints || [], faq = CONFIG.faq || [];
  let pts = CONFIG.aboutPoints || [], tst = CONFIG.testimonials || [];
  if (pv && !pts.length) pts = ["[Stichpunkt 1, z. B. wie lange du schon live spielst]", "[Stichpunkt 2, z. B. mit welchen Bands oder Artists]", "[Stichpunkt 3, z. B. wie viele Shows]"];
  if (pv && !tst.length) tst = [{ quote: "[Zitat einer Person, der du geholfen hast]", name: "[Vorname]", role: "[Instrument oder Band]" }, { quote: "[Zweites Zitat]", name: "[Vorname]", role: "[Instrument oder Band]" }];
  const hasAbout = CONFIG.videoUrl || CONFIG.photoUrl || pts.length;
  const media = pv && !CONFIG.videoUrl && !CONFIG.photoUrl ? `<div class="about-media ph">[Dein Video]</div>` : CONFIG.videoUrl
    ? `<video class="about-media" src="${esc(CONFIG.videoUrl)}" ${CONFIG.photoUrl ? `poster="${esc(CONFIG.photoUrl)}"` : ""} controls playsinline preload="metadata"></video>`
    : CONFIG.photoUrl ? `<img class="about-media" src="${esc(CONFIG.photoUrl)}" alt="${esc(CONFIG.aboutTitle || "")}">` : "";
  return {
    pain: pains.length ? `<section class="l-sec"><div class="l-inner">
      <h2 class="big">Kennst du das?</h2>
      <ul class="pains">${pains.map(t => `<li>${esc(t)}</li>`).join("")}</ul>
      <p class="pains-after">So muss es nicht sein. Ein gut gebautes Setup läuft jede Show gleich, und du kannst dich aufs Spielen konzentrieren.</p>
    </div></section>` : "",
    about: hasAbout ? `<section class="l-sec"><div class="l-inner"><div class="about${media ? "" : " no-media"}">
      ${media ? `<div>${media}</div>` : ""}
      <div><h2 class="big">${esc(CONFIG.aboutTitle || "Über mich")}</h2>${pts.length ? `<ul class="about-pts">${pts.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</div>
    </div></div></section>` : "",
    voices: tst.length ? `<section class="l-sec alt"><div class="l-inner">
      <h2 class="big">Was andere sagen.</h2>
      <div class="voices">${tst.map(t => `<figure><blockquote>„${esc(t.quote)}“</blockquote><figcaption><b>${esc(t.name)}</b>${t.role ? ` · ${esc(t.role)}` : ""}</figcaption></figure>`).join("")}</div>
    </div></section>` : "",
    faq: faq.length ? `<section class="l-sec"><div class="l-inner"><div class="pack">
      <div><h2 class="big">Häufige Fragen</h2></div>
      <div class="faq">${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(!pubPrice() && /Bezahlung/.test(q) && CONFIG.faqPaymentNoPrice ? CONFIG.faqPaymentNoPrice : a)}</p></details>`).join("")}</div>
    </div></div></section>` : ""
  };
}

function renderUnsub() {
  $("#bar").hidden = true;
  const u = S.ui.unsub, head = `<div class="logo" style="justify-content:center;font-size:20px">Playback Masterclass</div>`;
  const body = u.done === true ? `<h2>Du bist abgemeldet.</h2><p class="muted">Du bekommst keine Mails mehr zur Warteliste. Falls du es dir anders überlegst, trag dich einfach wieder ein.</p>`
    : u.done === false ? `<h2>Nichts zu tun</h2><p class="muted">Dieser Eintrag steht nicht (mehr) auf der Warteliste.</p>`
    : `<h2>Von der Warteliste abmelden?</h2><p class="muted">Dein Eintrag wird von der Warteliste genommen, und du bekommst keine Mails mehr dazu.</p><button class="btn primary" type="button" data-a="wlUnsub">Ja, abmelden</button>`;
  $("#app").innerHTML = `<div class="login-screen"><div class="login card">${head}${body}<div class="auth-links"><button type="button" data-a="goLanding">← Zur Startseite</button></div></div></div>`;
}

/* ---------- Persönliches Angebot (#angebot-<token>) ---------- */
const euro = n => Number(n).toLocaleString("de-DE") + "\u00a0€";
const offerLink = t => location.origin + "/angebot/" + t;
const parsePlan = txt => (txt || "").split("\n").map(l => l.trim()).filter(Boolean).map(l => { const i = l.indexOf(":"); return i > 0 ? { t: l.slice(0, i).trim(), d: l.slice(i + 1).trim() } : { t: l, d: "" }; });
const planText = plan => (plan || []).map(x => x.d ? x.t + ": " + x.d : x.t).join("\n");

async function loadOffer() {
  const o = S.ui.offer; if (!o) return;
  o.loading = true; render();
  const dev = (window.matchMedia && matchMedia("(max-width: 760px)").matches) || /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "mobil" : "desktop";
  let r = await sb.rpc("offer_get", { p_token: o.token, p_device: dev });
  if (r.error && /PGRST202|Could not find the function/.test((r.error.code || "") + r.error.message)) r = await sb.rpc("offer_get", { p_token: o.token });
  if (S.ui.offer !== o) return;
  o.loading = false; o.data = r.error ? null : r.data; o.err = r.error ? errText(r.error) : null;
  render();
}

function renderOffer() {
  $("#bar").hidden = true;
  document.body.classList.add("is-landing");
  const o = S.ui.offer, d = o.data, mail = CONFIG.contactEmail || "info@saschpak.de";
  const wa = (CONFIG.contactWhatsApp || "").replace(/[^\d]/g, "");
  const shell = inner => `<div class="landing offer-page"><div class="offer-wrap">
      <div class="offer-brand"><b>Playback Masterclass</b>${d && d.name ? `<span>Angebot für ${esc(firstName(d.name))}</span>` : ""}</div>${inner}</div></div>`;
  if (o.loading) { $("#app").innerHTML = shell(`<p class="muted" style="margin-top:40px">Lädt …</p>`); return; }
  if (!d) { $("#app").innerHTML = shell(`<h1 class="offer-h">Angebot nicht gefunden</h1><p>Dieser Link ist nicht (mehr) gültig. Schreib mir einfach an <a href="mailto:${esc(mail)}">${esc(mail)}</a>.</p>`); return; }
  const fn = firstName(d.name);
  const contact = `<div class="offer-ask"><h3>Noch Fragen?</h3><p>Schreib mir oder ruf kurz an${d.single_price || d.full_price ? ", gern auch zusammen mit deiner Band" : ""}.</p>
      <div class="offer-row"><a class="btn-line" href="mailto:${esc(mail)}?subject=${encodeURIComponent("Frage zu meinem Angebot")}">Mail an Sascha</a>${wa ? `<a class="btn-line" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</div></div>`;
  if (d.status !== "offen") {
    $("#app").innerHTML = shell(`<h1 class="offer-h">${d.status === "coaching" ? `Danke${fn ? ", <em>" + esc(fn) + "</em>" : ""}! Schön, dass du dabei bist.` : `Danke${fn ? ", <em>" + esc(fn) + "</em>" : ""}!`}</h1>
      <p class="offer-note">${d.status === "coaching" ? `Ich melde mich in den nächsten Tagen persönlich bei dir, schicke dir die Rechnung${d.pay_mode === "raten" ? " für die Anzahlung" : d.pay_mode === "einmal" ? " über den Gesamtbetrag" : ""} und deinen Zugang zur Plattform.` : "Ich melde mich in den nächsten Tagen persönlich bei dir, und wir machen einen Termin für deine Einzelstunde aus."}</p>${contact}`);
    return;
  }
  const months = d.months || CONFIG.offerMonths || 4, onceP = d.once_price > 0 ? d.once_price : d.full_price;
  const monthly = (d.full_price && d.full_price % months === 0 ? `insgesamt · ${months} × ${euro(d.full_price / months)} im Monat` : "insgesamt")
    + (d.full_price && onceP < d.full_price ? `<br>oder einmalig ${euro(onceP)}` : "");
  const pk = CONFIG.packageItems || [];
  const pick = o.confirm;
  const choose = (v, label, cls) => d.expired ? "" : pick === v
    ? `<div class="offer-confirm"><p>${v === "coaching" ? "Super! Wie möchtest du zahlen?" : "Soll ich mich wegen einer Einzelstunde bei dir melden?"}</p>
        ${v === "coaching" ? (() => { const m = months, r = Math.round(d.full_price / m);
          return `<div class="offer-paychoice" role="radiogroup" aria-label="Zahlungsweise">
            <label class="offer-radio"><input type="radio" name="offerPay" value="raten" checked><span><b>In ${m} Raten à ${euro(r)}</b><small>Die erste Rate ist deine Anzahlung, die weiteren zahlst du ab Kursstart.</small></span></label>
            <label class="offer-radio"><input type="radio" name="offerPay" value="einmal"><span><b>Einmalig ${euro(onceP)}</b><small>Du zahlst den Gesamtbetrag auf einmal.</small></span></label>
          </div><p class="offer-small" style="margin:0 0 12px">Danach melde ich mich persönlich mit der Rechnung und deinem Zugang.</p>`; })() : ""}
        <div class="offer-row"><button class="btn-ink" type="button" data-a="offerAnswer" data-v="${v}">${v === "coaching" ? "Ja, Coaching annehmen" : "Ja, bitte melden"}</button><button class="btn-line" type="button" data-a="offerPick" data-v="">Abbrechen</button></div></div>`
    : `<button class="${cls}" type="button" data-a="offerPick" data-v="${v}">${label}</button>`;
  const until = d.valid_until ? `${WD[pd(d.valid_until).getDay()]}, ${fmt(d.valid_until)}` : "";
  $("#app").innerHTML = shell(`
    <h1 class="offer-h">Dein Angebot${fn ? `, <em>${esc(fn)}</em>` : ""}</h1>
    ${d.note ? `<p class="offer-note">${esc(d.note)}</p>` : ""}
    <p class="offer-sig">Sascha · ${fmtY(d.created_at)}</p>
    ${(d.plan || []).length ? `<section class="offer-plan"><h2>Das nehmen wir uns vor</h2><ol>${d.plan.map(x => `<li><div><b>${esc(x.t)}</b>${x.d ? esc(x.d) : ""}</div></li>`).join("")}</ol></section>` : ""}
    ${until ? (d.expired ? `<div class="offer-deadline is-over">Dieses Angebot ist am <b>${until}</b> abgelaufen. Schreib mir gern, wenn du noch Interesse hast.</div>` : `<div class="offer-deadline">Gilt bis <b>${until}</b></div>`) : ""}
    ${d.full_price ? `<section class="offer-opt">
      <div class="offer-opt-head"><div>${d.full_label ? `<span class="offer-tag">${esc(d.full_label)}</span>` : ""}<h2>Das komplette Coaching</h2></div>
      <div class="offer-price">${d.full_was ? `<s>${euro(d.full_was)}</s>` : ""}<b>${euro(d.full_price)}</b><small>${monthly}</small></div></div>
      ${pk.length ? `<ul>${pk.map(([a, b]) => `<li><span>${esc(a)}</span><span>${esc(d.months ? String(b).replace(/über \d+ Monate/, "über " + d.months + " Monate") : b)}</span></li>`).join("")}</ul>` : ""}
      ${CONFIG.offerPaymentNote ? `<p class="offer-pay">${esc(CONFIG.offerPaymentNote)}</p>` : ""}
      ${choose("coaching", "Coaching annehmen", "btn-ink")}
      ${d.expired ? "" : `<p class="offer-small">Danach melde ich mich persönlich, schicke dir die Rechnung${CONFIG.offerPaymentNote ? " für die Anzahlung" : ""} und deinen Zugang.</p>`}</section>` : ""}
    ${d.single_price ? `<section class="offer-opt">
      <div class="offer-opt-head"><div><span class="offer-tag">Flexibel</span><h2>Einzelne 1:1-Stunden</h2></div>
      <div class="offer-price"><b>${euro(d.single_price)}</b><small>pro Stunde</small></div></div>
      <ul><li><span>Online, 60 Minuten</span><span>gezielt an deinen offenen Punkten</span></li><li><span>Termin</span><span>nach Absprache</span></li></ul>
      ${choose("einzelstunde", "Einzelstunde anfragen", "btn-line")}</section>` : ""}
    ${contact}
    <p class="offer-small" style="margin-top:28px">Alle Preise inkl. 19\u00a0% MwSt.</p>`);
}

function reachBox(me) {
  if (!me || me.status !== "waiting" || !("reach" in me)) return "";
  if (me.reach && !S.ui.reachEdit) return `<p class="reach-done">Ich erreiche dich auch unter <b>${esc(me.reach)}</b>. <button class="link-btn" type="button" data-a="reachEdit">Ändern</button></p>`;
  return `<form class="reach-form" data-f="wlReach" novalidate>
      <label for="wlReach">Damit ich dich schneller erreiche (freiwillig): dein Instagram-Name oder deine Handynummer für WhatsApp</label>
      <div class="reach-row"><input id="wlReach" name="reach" type="text" maxlength="80" autocomplete="off" placeholder="@deinname oder 0171 …" value="${esc(me.reach || "")}"><button class="btn-line" type="submit">Speichern</button></div>
    </form>`;
}

// Zeile unter der Überschrift: freie Plätze in Runde 1 oder Hinweis auf Runde 2
function spotsLine(sp) {
  if (sp.free > 0) return `<b>Noch ${sp.free} von ${sp.n}</b> Plätzen in Runde 1 frei${CONFIG.round2Short ? ` · ${esc(CONFIG.round2Short)}` : sp.taken ? ` · ${sp.taken} schon vergeben` : ""}`;
  return CONFIG.round2Text ? `<b>Runde 1 ist ausgebucht.</b> ${esc(CONFIG.round2Text)}` : "Erste Runde ausgebucht, Warteliste offen";
}
// Kopfleiste wie auf saschpak.de
function landingBar(signed) {
  const site = CONFIG.siteUrl || "https://saschpak.de/";
  return `<header class="l-bar"><div class="l-bar-in">
      <a class="l-brand" href="${esc(site)}">Saschpak</a>
      <nav class="l-links" aria-label="Saschpak"><a href="${esc(site)}#start">Start</a><a href="${esc(site)}#saschpakmadeit">Produktion</a><a href="${esc(site)}#schlagzeug">Schlagzeug</a><a aria-current="page">Coaching</a><a href="${esc(site)}#kontakt">Kontakt</a></nav>
      <div class="l-bar-act"><button class="lnk" type="button" data-a="goAuth" data-v="login">Anmelden</button>${signed ? "" : `<a class="btn-ink l-pill" href="#warteliste" data-a="toWaitlist">Warteliste</a>`}</div>
    </div></header>`;
}
function renderLanding() {
  $("#bar").hidden = true;
  const giftFile = CONFIG.giftFile || (S.preview ? "#" : "");
  document.body.classList.add("is-landing");
  const w = S.wl || { stats: { waiting: 0, invited: 0 } }, me = w.me;
  const gh = giftHero(), launch = esc(CONFIG.launchText.replace(/^Die erste Runde startet /, "").replace(/\.$/, ""));
  let box;
  if (gh && me && me.status === "waiting") box = `<div class="wl-status" id="wlBox">
      ${me.confirmed === false
        ? `<div class="place place-early"><b>Check deine Mails.</b></div><p>Ich habe dir eine Mail geschickt. Bestätige deine Adresse über den Link darin, dann bekommst du das PDF. Nichts bekommen? Schau auch im Spam-Ordner nach.</p>`
        : `<div class="place place-early"><b>Hier ist dein PDF.</b></div><div class="actions"><a class="btn-ink" href="${esc(giftFile)}" download>PDF herunterladen</a></div>`}
      ${reachBox(me)}
      <p>${showPlace(me.position) ? `Du stehst außerdem als <b>Nr.\u00a0${me.position}</b> auf der Warteliste` : `Du gehörst außerdem zu den <b>ersten ${placeBucket(me.position)}</b> auf der Warteliste`} der Playback Masterclass. Ich melde mich bei dir, bevor es ${launch} losgeht, und wir sprechen kostenlos über dein Setup.</p>
      ${ebActive() ? `<p class="eb-line"><span class="eb-tag">Early-Bird</span><span>Die ersten Buchungen ${esc(ebShort())}.</span></p>` : ""}
      <p class="muted" style="font-size:14px">Unter diesem Link siehst du jederzeit deinen Stand:</p>
      <div class="copyrow"><code id="placeUrl">${esc(placeLink(w.token))}</code><button class="btn-ink" type="button" data-a="copyPlace">Kopieren</button></div>
      <p class="muted" style="font-size:13px">Doch kein Interesse? <a href="#abmelden-${esc(w.token)}">Von der Warteliste abmelden</a></p></div>`;
  else if (me && me.status === "waiting") box = `<div class="wl-status" id="wlBox">
      ${showPlace(me.position) ? `<div class="place"><b>Nr.\u00a0${me.position}</b><span>auf der Warteliste</span></div>`
        : `<div class="place place-early"><b>Du bist dabei.</b></div><p>Du gehörst zu den <b>ersten ${placeBucket(me.position)}</b> auf der Warteliste.</p>`}
      ${me.early_bird && ebText() ? `<p class="eb-line"><span class="eb-tag">Early-Bird</span><span>Du zahlst ${esc(ebText())}.</span></p>`
        : ebActive() ? `<p class="eb-line"><span class="eb-tag">Early-Bird</span><span>Die ersten Buchungen ${esc(ebShort())}.</span></p>` : ""}
      ${me.confirmed === false ? `<p class="confirm-hint"><b>Fast geschafft:</b> Ich habe dir eine Mail geschickt. Bitte bestätige deinen Eintrag über den Link darin. Nichts bekommen? Schau auch im Spam-Ordner nach.</p>` : ""}
      <p>Danke${firstName(me.name) ? ", " + esc(firstName(me.name)) : ""}! Als Nächstes sprechen wir kurz, unverbindlich und kostenlos, über dein Setup und schauen, ob das Coaching zu dir passt.</p>
      ${CONFIG.introCallUrl ? `<div class="actions"><a class="btn-ink" href="${esc(CONFIG.introCallUrl)}" target="_blank" rel="noopener">Termin fürs Kennenlerngespräch wählen</a></div><p class="muted" style="font-size:14px">Lieber später? Kein Problem, ich melde mich bei dir.</p>` : `<p class="muted">Ich melde mich in der Reihenfolge der Warteliste per Mail bei dir für einen Termin.</p>`}
      ${reachBox(me)}
      ${giftFile ? (me.confirmed === false ? `<div class="gift"><span class="eb-tag">Geschenk</span><span>${esc(CONFIG.giftTitle)}: Sobald du deinen Eintrag bestätigt hast, kannst du es hier herunterladen und bekommst es per Mail.</span></div>`
        : `<div class="gift"><span class="eb-tag">Geschenk</span><span>${esc(CONFIG.giftTitle)}</span><a class="btn small" href="${esc(giftFile)}" download>Herunterladen</a></div>`) : ""}
      <p class="muted" style="font-size:14px">Unter diesem Link siehst du jederzeit deinen Stand auf der Warteliste:</p>
      <div class="copyrow"><code id="placeUrl">${esc(placeLink(w.token))}</code><button class="btn-ink" type="button" data-a="copyPlace">Kopieren</button></div>
      <p class="muted" style="font-size:13px">Doch kein Interesse? <a href="#abmelden-${esc(w.token)}">Von der Warteliste abmelden</a></p></div>`;
  else if (me && me.status === "invited") box = `<div class="wl-status" id="wlBox"><p style="font-size:24px;font-weight:800;font-stretch:76%">Dein Teilnehmerplatz ist frei.</p><p class="muted">Registriere dich mit der E-Mail-Adresse, mit der du dich eingetragen hast.</p><button class="btn-ink" type="button" data-a="goAuth" data-v="register">Konto erstellen</button></div>`;
  else box = `<form class="wl-form" data-f="waitlist" id="wlBox" data-step="formular" novalidate>
      ${giftFile && !gh ? `<div class="gift-inline">${CONFIG.giftPreview ? `<img src="${esc(CONFIG.giftPreview)}" alt="" width="72" height="102">` : ""}<div><span class="eb-tag">Gratis dazu</span><b>${esc(CONFIG.giftTitle)}</b><span>Bekommst du nach dem Eintragen per Mail.</span></div></div>` : ""}
      <div class="field"><label for="wlEmail">Deine E-Mail-Adresse</label><input id="wlEmail" name="email" type="email" autocomplete="email" inputmode="email" maxlength="200" placeholder="name@beispiel.de"></div>
      <div class="hp" aria-hidden="true"><label for="wlWebsite">Website</label><input id="wlWebsite" name="website" type="text" tabindex="-1" autocomplete="off"></div>
      <button class="btn-ink" type="submit">${gh ? esc(CONFIG.giftButton || "PDF gratis holen") : "Kostenlos eintragen"}</button>
      ${gh ? `<p class="form-note">Du bekommst das PDF per Mail, sobald du deine Adresse bestätigt hast. Damit stehst du auch unverbindlich auf der Warteliste der Playback Masterclass und erfährst als Erstes, wenn es losgeht.</p>`
        : `<p class="form-note"><b>Kein Spam.</b> Ich schreibe dir nur wegen des PDFs und zum Start. Kostenlos und unverbindlich: Erst sprechen wir ${CONFIG.introCallMinutes || 20} Minuten über dein Setup, dann entscheidest du.</p>`}
      <p class="consent-note">Mit dem Eintragen bist du einverstanden, dass ich deine Angaben speichere und dir ${gh ? "das PDF und Infos zur Playback Masterclass" : giftFile ? "das PDF und Infos zum Start" : "Infos zum Start"} per Mail schicke. Abmelden geht jederzeit.${CONFIG.datenschutzUrl ? ` <a href="${esc(CONFIG.datenschutzUrl)}" target="_blank" rel="noopener">Datenschutz</a>` : ""}</p>
    </form>`;
  const pk = CONFIG.packageItems || [], X = landingExtras();
  const signed = !!(me && me.status);
  const sp = spotsInfo();
  const round = `${sp.free > 0 ? `${sp.n} Teilnehmerplätze` : "Erste Runde ausgebucht"} · ${esc(CONFIG.launchText.replace(/^Die erste Runde startet /, "Start ").replace(/\.$/, ""))}`;
  const video = CONFIG.videoUrl ? `<video class="hero-video" src="${esc(CONFIG.videoUrl)}" ${CONFIG.photoUrl ? `poster="${esc(CONFIG.photoUrl)}"` : ""} controls playsinline preload="metadata"></video>` : "";
  const mods = CONFIG.courseModules || [], pts = CONFIG.aboutPoints || [];
  const heroHtml = gh ? `<section class="l-sec hero-sec" id="hero"><div class="l-inner"><div class="hero2 gift-hero">
      <div class="hero-main">
        <span class="eyebrow">Gratis von Saschpak</span>
        <h1 class="hero">${esc(CONFIG.giftHeadline)} <em>${esc(CONFIG.giftHeadlineEm)}</em></h1>
        <p class="lead">${esc(CONFIG.giftLead)}</p>
        <div class="wl-box" id="warteliste">${box}</div>
      </div>
      ${CONFIG.giftPreview ? `<div class="hero-side"><img class="gift-preview" src="${esc(CONFIG.giftPreview)}" alt="Vorschau: ${esc(CONFIG.giftTitle)}" width="720" height="1018"></div>` : ""}
    </div></div></section>
    <section class="l-sec" id="masterclass"><div class="l-inner"><div class="hero2${video ? "" : " no-video"}">
      <div class="hero-main">
        <span class="eyebrow">Und wenn du mehr willst · Start ${launch}</span>
        <h2 class="big">Die Playback Masterclass: Playback, das auf der Bühne <em>einfach läuft.</em></h2>
        <p class="lead" style="margin-top:14px">Für Bands und Artists, die live mit Ableton spielen. In 4 Monaten bauen wir zusammen dein komplettes Set, mit meinen Templates und Workflows.</p>
        <p class="hero-spots"><span class="dot" aria-hidden="true"></span><span>${spotsLine(sp)}</span></p>
        <div class="cta"><a class="btn-line" href="#kurs" data-a="toKurs">Was ist drin?</a></div>
      </div>
      ${video ? `<div class="hero-side">${video}</div>` : ""}
    </div></div></section>` : `<section class="l-sec hero-sec" id="hero"><div class="l-inner"><div class="hero2${video ? "" : " no-video"}">
      <div class="hero-main">
        <div class="l-status"><span class="eyebrow"><i class="l-dot" aria-hidden="true"></i>${esc(CONFIG.heroEyebrow || "von Saschpak")}</span>${CONFIG.round2Label ? `<span class="eyebrow">${esc(CONFIG.round2Label)}</span>` : ""}</div>
        <h1 class="hero">Playback, das live <em>einfach läuft.</em></h1>
        ${video ? `<button class="intro-strip" type="button" data-a="playIntro">${CONFIG.photoUrl ? `<img src="${esc(CONFIG.photoUrl)}" alt="" width="54" height="96">` : ""}<span><b>${esc((CONFIG.aboutTitle || "Hi, ich bin Sascha.").replace(/\.$/, "."))}</b><span>${esc(CONFIG.introStripText || "")}</span></span><span class="play-ic" aria-hidden="true"></span></button>` : ""}
        <p class="lead">${CONFIG.heroLeadStrong ? `<b class="lead-strong">${esc(CONFIG.heroLeadStrong)}</b> ` : ""}${esc(CONFIG.heroLead || "")}</p>
        <p class="hero-spots"><span class="dot" aria-hidden="true"></span><span>${spotsLine(sp)}</span></p>
        <div class="wl-box" id="warteliste">${box}</div>
      </div>
      ${video ? `<div class="hero-side">${video}</div>` : ""}
    </div></div></section>`;
  $("#app").innerHTML = `<div class="landing">
    ${S.preview ? `<div class="preview-banner">Vorschau: Platzhalter in eckigen Klammern siehst nur du unter diesem Link.</div>` : ""}
    ${signed ? "" : `<div class="sticky-cta" id="stickyCta" aria-hidden="true"><div class="sticky-inner"><span>${gh ? "Gratis: " + esc(CONFIG.giftTitle.replace(/^Meine /, "meine ").replace(/ als PDF$/, "")) : sp.free > 0 ? `Noch <b>${sp.free}</b> ${sp.free === 1 ? "Platz" : "Plätze"} frei` : "Warteliste offen"}</span><a class="btn-ink" href="#warteliste" data-a="toWaitlist" tabindex="-1">${gh ? "PDF holen" : "Kostenlos eintragen"}</a></div></div>`}
    ${landingBar(signed)}
    ${heroHtml}
    <section class="l-sec alt" id="kurs"><div class="l-inner"><div class="pack">
      <div><h2 class="big">Das bekommst&nbsp;du.</h2></div>
      <div>${pk.length ? `<ul class="incl">${pk.map(i => Array.isArray(i) ? `<li>${esc(i[0])}<span>${esc(i[1])}</span></li>` : `<li>${esc(i)}</li>`).join("")}</ul>` : ""}${CONFIG.needText ? `<p class="need-note">${esc(CONFIG.needText).replace(/^([^:]+:)/, "<b>$1</b>")}</p>` : ""}
        ${mods.length ? `<details class="mods-toggle"><summary>Alle ${mods.length} Kursmodule ansehen</summary>${CONFIG.courseIntro ? `<p class="muted" style="margin-top:12px">${esc(CONFIG.courseIntro)}</p>` : ""}<ol class="modules">${mods.map((m, i) => `<li><span class="mnum">${String(i + 1).padStart(2, "0")}</span><div><b>${esc(m[0])}</b><span>${esc(m[1])}</span></div></li>`).join("")}</ol>${CONFIG.courseFinale ? `<p class="finale">${esc(CONFIG.courseFinale)}</p>` : ""}</details>` : ""}
      </div>
    </div></div></section>
    ${CONFIG.priceHeadline ? `<section class="l-sec" id="paket"><div class="l-inner"><div class="pack" data-step="preis">
      <div><span class="eyebrow">${esc(CONFIG.packEyebrow || `Erste Runde · ${sp.n} Teilnehmerplätze`)}</span>${priceBlock()}</div>
      <div>${spotsMeter()}<h3 class="lsteps-h" style="margin-top:28px">So läuft es ab</h3><ol class="lsteps">
        <li><b>Eintragen</b><span>Kostenlos und unverbindlich${giftFile ? ", mit Gratis-PDF" : ""}.</span></li>
        <li><b>Kennenlerngespräch</b><span>${CONFIG.introCallMinutes || 20} Minuten über dein Setup und deine Shows. Ich melde mich in der Reihenfolge der Warteliste.</span></li>
        <li><b>Entscheiden</b><span>Erst wenn du zusagst, wird es verbindlich.</span></li>
      </ol></div>
    </div></div></section>` : ""}
    ${pts.length ? `<section class="l-sec alt"><div class="l-inner"><div class="pack"><div><h2 class="big">${esc(CONFIG.aboutTitle || "Über mich")}</h2></div><ul class="about-pts">${pts.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div></div></section>` : ""}
    ${X.voices}
    ${X.faq}
    ${signed ? "" : `<section class="l-sec alt final-cta"><div class="l-inner">${gh ? `<h2 class="big">Fang mit den Shortcuts an.</h2><p class="lead">Gratis als PDF, und du erfährst als Erstes, wenn die Masterclass startet.</p><div class="cta"><a class="btn-ink" href="#warteliste" data-a="toWaitlist">${esc(CONFIG.giftButton || "PDF gratis holen")}</a></div>` : `<h2 class="big">Bereit für deine nächste Show?</h2><p class="lead">Trag dich ein, und wir sprechen kostenlos über dein Setup.</p><div class="cta"><a class="btn-ink" href="#warteliste" data-a="toWaitlist">Kostenlos eintragen</a></div>`}</div></section>`}
  </div>`;
  setupSticky();
  setupFunnel();
}

/* ---------- Auth-Ansichten ---------- */
function renderAuth() {
  $("#bar").hidden = true;
  const v = S.ui.recovery ? "recovery" : S.authView;
  const head = `<div class="logo" style="justify-content:center;font-size:20px">Playback Masterclass</div>`;
  let body = "";
  if (v === "login") body = `<form class="login card" data-f="login" novalidate>${head}
      <div class="field"><label class="label" for="email">E-Mail</label><input id="email" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label class="label" for="pw">Passwort</label><input id="pw" name="pw" type="password" autocomplete="current-password" required></div>
      <button class="btn primary" type="submit">Anmelden</button>
      <div class="auth-links"><button type="button" data-a="authView" data-v="register">Konto erstellen</button><button type="button" data-a="authView" data-v="forgot">Passwort vergessen?</button></div>
      <div class="auth-links"><button type="button" data-a="goLanding">← Zur Startseite und Warteliste</button></div></form>`;
  if (v === "register") body = `<form class="login card" data-f="register" novalidate>${head}
      <p class="muted" style="font-size:14px">Registriere dich mit der E-Mail-Adresse, mit der dein Coach dich eingeladen hat. Noch keine Einladung? <button type="button" class="linkbtn" data-a="goLanding">Trag dich auf die Warteliste ein.</button></p>
      <div class="field"><label class="label" for="rname">Name</label><input id="rname" name="name" type="text" autocomplete="name" required></div>
      <div class="field"><label class="label" for="remail">E-Mail</label><input id="remail" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label class="label" for="rpw">Passwort (mindestens 8 Zeichen)</label><input id="rpw" name="pw" type="password" autocomplete="new-password" minlength="8" required></div>
      <button class="btn primary" type="submit">Konto erstellen</button>
      <div class="auth-links"><button type="button" data-a="authView" data-v="login">Ich habe schon ein Konto</button></div></form>`;
  if (v === "forgot") body = `<form class="login card" data-f="forgot" novalidate>${head}
      <p class="muted" style="font-size:14px">Gib deine E-Mail-Adresse ein. Wir schicken dir einen Link, mit dem du ein neues Passwort setzt.</p>
      <div class="field"><label class="label" for="femail">E-Mail</label><input id="femail" name="email" type="email" autocomplete="email" required></div>
      <button class="btn primary" type="submit">Link senden</button>
      <div class="auth-links"><button type="button" data-a="authView" data-v="login">Zurück zur Anmeldung</button></div></form>`;
  if (v === "recovery") body = `<form class="login card" data-f="recovery" novalidate>${head}
      <p class="muted" style="font-size:14px">Wähle ein neues Passwort.</p>
      <div class="field"><label class="label" for="npw">Neues Passwort (mindestens 8 Zeichen)</label><input id="npw" name="pw" type="password" autocomplete="new-password" minlength="8" required></div>
      <button class="btn primary" type="submit">Passwort speichern</button></form>`;
  if (v === "sent") body = `<div class="login card">${head}<h2>Schau in dein Postfach</h2><p class="muted">${esc(S.ui.msg.sent || "")}</p>
      <div class="auth-links"><button type="button" data-a="authView" data-v="login">Zur Anmeldung</button></div></div>`;
  $("#app").innerHTML = `<div class="login-screen">${body}</div>`;
}

/* ---------- Fuß ---------- */
function renderFoot() {
  const links = [[CONFIG.impressumUrl, "Impressum"], [CONFIG.datenschutzUrl, "Datenschutz"]].filter(x => x[0]);
  $("#foot").innerHTML = links.length ? links.map(([u, t]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`).join("") : "";
}

/* ---------- Kopf und Navigation ---------- */
function renderChrome() {
  $("#bar").hidden = false;
  $("#adminLink").hidden = S.me.role !== "coach";
  document.querySelectorAll("#nav a").forEach(a => {
    if (a.getAttribute("href") === "#" + S.view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const cur = $("#nav a[aria-current]"), nav = $("#nav");
  if (cur && nav && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, cur.offsetLeft - nav.offsetLeft - nav.clientWidth / 2 + cur.offsetWidth / 2);
  if (nav && !nav.dataset.sc) { nav.dataset.sc = "1"; nav.addEventListener("scroll", () => nav.classList.toggle("scrolled", nav.scrollLeft > 4), { passive: true }); }
  if (nav) nav.classList.toggle("scrolled", nav.scrollLeft > 4);
}

// Keine einzelnen Wörter in der letzten Zeile: auf Startseite und Angebot das letzte Leerzeichen
// eines Textes durch ein festes ersetzen, wenn die letzten zwei Wörter zusammen kurz sind.
function tieLastWords(root) {
  if (!root) return;
  root.querySelectorAll("p, li, li > span, li > b, summary, h1, h2, h3, figcaption, blockquote, .eb-line span, .modules span, .lsteps span").forEach(el => {
    const nodes = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) if (!n.parentElement.closest("a, button, code, input, label")) nodes.push(n);
    const text = nodes.map(x => x.textContent).join(""), trimmed = text.replace(/\s+$/, "");
    // nur bei mindestens drei Wörtern und wenn das Ende noch nicht gebunden ist
    if (trimmed.split(/[\s\u00a0]+/).length < 3 || /\u00a0\S+$/.test(trimmed)) return;
    const sp = trimmed.lastIndexOf(" ");
    if (sp < 1) return;
    const lastWord = trimmed.slice(sp + 1), prevWord = trimmed.slice(0, sp).split(/\s/).pop();
    if ((lastWord + prevWord).length > 26) return;
    // das Leerzeichen an Position sp im richtigen Textknoten ersetzen
    let pos = 0;
    for (const x of nodes) {
      const len = x.textContent.length;
      if (sp < pos + len) { const i = sp - pos; x.textContent = x.textContent.slice(0, i) + "\u00a0" + x.textContent.slice(i + 1); break; }
      pos += len;
    }
  });
}
function render() {
  renderFoot();
  document.body.classList.remove("is-landing");
  if (S.ui.offer) { renderOffer(); return tieLastWords($("#app")); }
  if (S.ui.recovery) return renderAuth();
  if (!S.session) { if (S.ui.unsub) return renderUnsub(); if (S.showAuth) return renderAuth(); renderLanding(); return tieLastWords($("#app")); }
  if (!S.me && S.meLoading) { $("#bar").hidden = true; $("#app").innerHTML = `<div class="loading">Lädt …</div>`; return; }
  if (!S.me) {
    $("#bar").hidden = true;
    $("#app").innerHTML = `<div class="login-screen"><div class="login card"><h2>Kein Zugang</h2><p class="muted">Zu diesem Konto wurde kein Profil gefunden. Lade die Seite einmal neu. Bleibt die Meldung, wende dich bitte an deinen Coach.</p><div class="actions"><button class="btn primary" type="button" data-a="reloadPage">Neu laden</button><button class="btn" type="button" data-a="logout">Abmelden</button></div></div></div>`;
    return;
  }
  if (!S.D) { $("#app").innerHTML = `<div class="loading">Lädt …</div>`; return; }
  if (S.view === "admin" && S.me.role !== "coach") S.view = "start";
  // Coach sieht die Plattform als Schüler: S.me wird nur fürs Zeichnen getauscht, Speichern ist gesperrt
  const coachMe = S.me, va = S.viewAs && coachMe.role === "coach" && S.view !== "admin" ? S.D.profiles.find(p => p.id === S.viewAs) : null;
  if (S.viewAs && !va) S.viewAs = null;
  if (va) S.me = va;
  try {
    renderChrome();
    const pre = preLaunch() && S.me.role !== "coach" && !S.me.early_access && (S.view === "start" || S.view === "kurs");
    const v = pre ? viewPrelaunch : { start: viewStart, kurs: viewKurs, sessions: viewSessions, downloads: viewDownloads, news: viewNews, konto: viewKonto, admin: viewAdmin, bald: viewPrelaunch }[S.view] || viewStart;
    $("#app").innerHTML = (va ? `<div class="viewas-bar" role="status"><span>Du siehst die Plattform als <b>${esc(va.full_name || va.email)}</b>. Hier wird nichts gespeichert.</span><button class="btn small" type="button" data-a="viewAsExit">Zurück zum Admin</button></div>` : "") + v();
  } finally { S.me = coachMe; }
  document.body.classList.toggle("is-viewas", !!va);
  afterRender();
  if (S.view === "admin" && S.me.role === "coach") {
    saveAdminUi();
    if (adminScrollRestore != null) { const y = adminScrollRestore; adminScrollRestore = null; requestAnimationFrame(() => window.scrollTo(0, y)); }
  }
}
// Kursvideo: signierten Bunny-Link holen (gilt 4 Stunden, wir merken ihn 3 Stunden)
const videoCache = {};
async function mountVideo() {
  const box = $("[data-video]"); if (!box) return;
  const id = box.dataset.video, c = videoCache[id];
  let url = c && c.until > Date.now() ? c.url : null;
  if (!url) {
    const { data, error } = await sb.rpc("lesson_video_url", { p_lesson: id });
    if (error || !data) { if (box.isConnected) box.innerHTML = `<p class="soon">Das Video ist gerade nicht verfügbar. Lade die Seite neu oder schreib mir, wenn es so bleibt.</p>`; return; }
    url = data; videoCache[id] = { url, until: Date.now() + 3 * 3600e3 };
  }
  const now = $(`[data-video="${id}"]`); if (!now || now.querySelector("iframe")) return;
  now.innerHTML = `<iframe src="${esc(url)}&autoplay=false&preload=true&responsive=true" title="Lektionsvideo" loading="lazy" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
}
let cdTimer;
function afterRender() {
  mountVideo();
  clearInterval(cdTimer);
  const cd = $("[data-cd]");
  if (!cd) return;
  const end = new Date(cd.dataset.cd).getTime();
  const tick = () => {
    let t = Math.max(0, Math.floor((end - Date.now()) / 1000));
    const v = { d: Math.floor(t / 86400), h: Math.floor(t % 86400 / 3600), m: Math.floor(t % 3600 / 60), s: t % 60 };
    for (const k in v) { const el = cd.querySelector(`[data-u="${k}"]`); if (el) el.textContent = String(v[k]).padStart(2, "0"); }
    if (t === 0) { clearInterval(cdTimer); if (S.view !== "bald") render(); }
  };
  tick(); cdTimer = setInterval(tick, 1000);
}

/* ---------- Vor dem Kursstart: Startseite mit Countdown ---------- */
const preLaunch = () => !!CONFIG.courseStart && Date.now() < new Date(CONFIG.courseStart).getTime();
function viewPrelaunch() {
  const me = S.me, start = new Date(CONFIG.courseStart || Date.now());
  const day = start.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  const time = start.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  const done = (() => { try { return JSON.parse(localStorage.getItem("pc-prep-" + me.id) || "[]"); } catch (e) { return []; } })();
  const steps = CONFIG.prelaunchSteps || [], prep = CONFIG.prelaunchPrep || [], nw = (S.D.news || [])[0];
  return `<section class="view prelaunch">
    ${me.role === "coach" ? `<div class="notice">Vorschau: So sehen Teilnehmer ihre Startseite bis zum Kursstart. Das Datum stellst du in den Einstellungen unter <code>courseStart</code> ein.</div>` : ""}
    <div class="intro"><span class="label">Playback Masterclass · Runde 1</span><h1>Schön, dass du dabei bist${me.full_name ? ", " + esc(firstName(me.full_name)) : ""}!</h1>
      <p class="lead pl-lead">Am <b>${esc(day)}</b> um ${esc(time)} Uhr geht's los. Bis dahin bleibt der Kurs noch geschlossen.</p></div>
    <div class="countdown" data-cd="${esc(CONFIG.courseStart || "")}" role="timer" aria-label="Zeit bis zum Kursstart">
      ${[["d", "Tage"], ["h", "Stunden"], ["m", "Minuten"], ["s", "Sekunden"]].map(([u, t]) => `<div><b data-u="${u}">00</b><span>${t}</span></div>`).join("")}
    </div>
    ${oneOnOneTeaser(me)}
    <div class="two">
      ${steps.length ? `<div class="card"><h2>So geht's weiter</h2><ol class="lsteps">${steps.map(([b, t]) => `<li><b>${esc(b)}</b><span>${esc(t)}</span></li>`).join("")}</ol></div>` : ""}
      ${prep.length ? `<div class="card"><h2>Bis dahin vorbereiten</h2><div class="prep">${prep.map((t, i) => `<label class="inline-check"><input class="check" type="checkbox" data-prep="${i}" ${done.includes(i) ? "checked" : ""}><span>${esc(t)}</span></label>`).join("")}</div></div>` : ""}
    </div>
    ${nw ? `<a class="card" href="#news" style="text-decoration:none;color:inherit"><span class="label">Neu · ${fmt(nw.published_at)}</span><b>${esc(nw.title)}</b></a>` : ""}
    <p class="muted" style="font-size:14px">Fragen bis dahin? Schreib mir einfach an <a href="mailto:info@saschpak.de">info@saschpak.de</a>.</p>
  </section>`;
}

function oneOnOneTeaser(me) {
  const preview = me.role === "coach";
  const up = upcomingOf(me.id)[0], total = preview ? (me.package_total || 4) : me.package_total, left = preview ? total : leftFor(me), free = freeSlots();
  if (up) { const t = fmtTs(up.starts_at); return `<div class="card pl-1on1"><div class="pl-1on1-head"><h2>${up.status === "requested" ? "Dein 1:1 ist angefragt" : "Dein nächstes 1:1"}</h2><span class="pl-left"><b>${Math.max(0, left)}</b> von ${total} übrig</span></div><p><b>${t.wd}, ${fmt(t.date)} um ${t.time} Uhr</b>${up.topic ? ` · ${esc(up.topic)}` : ""}</p>${up.status === "requested" ? `<p class="muted" style="font-size:14px">Ich bestätige dir den Termin per Mail.</p>` : ""}<div class="actions"><a class="btn" href="#sessions">Zu deinen 1:1s</a>${left > 0 ? `<a class="btn quiet" href="#sessions">Noch eins anfragen</a>` : ""}</div></div>`; }
  if (left <= 0) return "";
  const next = free.slice(0, 4);
  return `<div class="card pl-1on1">${preview ? `<p class="notice" style="margin:0">Vorschau: So sehen Schüler mit einem 1:1-Paket diese Karte.</p>` : ""}
    <div class="pl-1on1-head"><h2>Starte schon vorher mit einem 1:1</h2><span class="pl-left"><b>${left}</b> von ${total} übrig</span></div>
    <p class="muted">Du musst nicht bis zum Kursstart warten. Such dir eine Zeit aus und frag dein erstes 1:1 an, ich bestätige dir den Termin. Dann schauen wir uns dein Setup an.</p>
    ${next.length ? `<div class="pl-slots">${next.map(x => `<button type="button" class="slot-btn" data-a="slotGo" data-id="${x.id}">${dayLabel(x.starts_at)} · ${fmtTs(x.starts_at).time}</button>`).join("")}</div>
      <div><a class="btn primary" href="#sessions">Alle freien Zeiten ansehen</a></div>`
      : `<p class="muted" style="font-size:14px">Gerade sind keine freien Zeiten eingestellt. Schreib mir einfach an <a href="mailto:${esc(CONFIG.contactEmail || "info@saschpak.de")}">${esc(CONFIG.contactEmail || "info@saschpak.de")}</a>, dann finden wir einen Termin.</p>`}
  </div>`;
}

/* ---------- Schüler: Übersicht ---------- */
function viewStart() {
  const me = S.me, n = nextLessonFor(me), mods = modsSorted();
  const expired = me.course_access && accessExpired(me);
  const blocked = (!me.course_access || expired) && me.role !== "coach";
  let resume;
  if (expired) resume = `<p class="muted">Dein Zugang zum Videokurs ist am ${fmtY(accessUntil(me))} abgelaufen. Schreib mir an <a href="mailto:${esc(CONFIG.contactEmail || "info@saschpak.de")}">${esc(CONFIG.contactEmail || "info@saschpak.de")}</a>, wenn du verlängern möchtest.</p>`;
  else if (blocked) resume = `<p class="muted">Dein Coach schaltet den Kurs für dich frei.</p>`;
  else if (!n.lesson) resume = `<p class="muted">Hier erscheint die nächste Lektion, sobald der Kurs Inhalte hat.</p>`;
  else if (n.allDone) {
    const lockedIx = mods.findIndex(m => !openFor(me, m));
    resume = lockedIx >= 0
      ? `<div class="lock-note">${LOCK}<span>Du hast alle freigeschalteten Lektionen geschafft. Modul ${lockedIx + 1} „${esc(mods[lockedIx].title)}“: ${esc(access(me, mods[lockedIx]).long)}</span></div>`
      : `<p>Du hast den ganzen Kurs abgeschlossen. Stark!</p>`;
  } else {
    const l = n.lesson, m = modOf(l);
    resume = `<div class="resume"><button class="thumb" type="button" data-a="openLesson" data-id="${l.id}" aria-label="Lektion öffnen"><span class="play"><span class="tri"></span></span></button>
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0"><span class="muted" style="font-size:13px">Modul ${modIndex(m) + 1} · ${esc(m.title)}</span><h2>${esc(l.title)}</h2>
      <span class="muted mono" style="font-size:12px">${mmss(l.duration_seconds)} min</span>
      <div style="margin-top:6px"><button class="btn primary" type="button" data-a="openLesson" data-id="${l.id}">Weiter ansehen</button></div></div></div>`;
  }
  const up = upcomingOf(me.id)[0];
  const next = up ? (() => { const t = fmtTs(up.starts_at), d = pd(t.date); return `<div class="date-row"><div class="cal"><span>${MON[d.getMonth()]}</span><b>${d.getDate()}</b></div><div><b>${esc(up.topic || "1:1")}</b><p class="muted" style="font-size:13px">${t.wd}, ${t.time} Uhr</p></div></div>`; })()
    : `<p class="muted">Du hast gerade kein 1:1 gebucht. Noch ${Math.max(0, leftFor(me))} von ${me.package_total} Sessions offen.</p>${leftFor(me) > 0 && freeSlots().length ? `<a class="btn primary" href="#sessions" style="margin-top:14px">1:1 anfragen</a>` : ""}`;
  const last = sessionsOf(me.id)[0];
  const tasks = last ? last.session_tasks.filter(t => !t.done) : [];
  const nw = S.D.news[0];
  return `<section class="view">
    <div class="intro"><h1>Hey${me.full_name ? " " + esc(firstName(me.full_name)) : ""}</h1></div>
    <div class="card"><span class="label">Weiter im Kurs</span>${resume}${blocked ? "" : progressHTML(me)}</div>
    <div class="two">
      <div class="card"><span class="label">Nächstes 1:1</span><div>${next}</div></div>
      <div class="card"><span class="label">Deine Aufgaben</span><div class="tasks">${tasks.length ? tasks.map(taskHTML).join("") : `<p class="muted">Keine offenen Aufgaben.</p>`}</div></div>
    </div>
    ${nw ? `<a class="card" href="#news" style="text-decoration:none;color:inherit"><span class="label">Neu · ${fmt(nw.published_at)}</span><b>${esc(nw.title)}</b></a>` : ""}
  </section>`;
}
const taskHTML = t => `<div class="task"><input class="check" type="checkbox" id="t-${t.id}" data-task="${t.id}" ${t.done ? "checked" : ""}><label for="t-${t.id}">${esc(t.body)}</label></div>`;

/* ---------- Schüler: Kurs ---------- */
function viewKurs() {
  const me = S.me, mods = modsSorted();
  if (!me.course_access) return `<section class="view"><div class="intro"><h1>${esc(CONFIG.courseTitle)}</h1></div><p class="card muted">Der Videokurs ist für dich noch nicht freigeschaltet. Sprich deinen Coach an, wenn du Zugang möchtest.</p></section>`;
  if (accessExpired(me)) return `<section class="view"><div class="intro"><h1>${esc(CONFIG.courseTitle)}</h1></div><p class="card muted">Dein Zugang zum Videokurs ist am ${fmtY(accessUntil(me))} abgelaufen. Schreib mir an <a href="mailto:${esc(CONFIG.contactEmail || "info@saschpak.de")}">${esc(CONFIG.contactEmail || "info@saschpak.de")}</a>, wenn du verlängern möchtest.</p></section>`;
  if (!mods.length) return `<section class="view"><div class="intro"><h1>${esc(CONFIG.courseTitle)}</h1></div><p class="card muted">Der Kurs hat noch keine Inhalte.</p></section>`;
  const done = progressOf(me.id);
  let sel = S.ui.lesson && getLesson(S.ui.lesson);
  if (!sel || !openFor(me, modOf(sel))) { sel = nextLessonFor(me).lesson; S.ui.lesson = sel ? sel.id : null; }
  if (S.ui.viewMod == null || !mods.some(m => m.id === S.ui.viewMod)) S.ui.viewMod = sel ? sel.module_id : mods[0].id;
  const vm = mods.find(m => m.id === S.ui.viewMod), va = access(me, vm), vls = lessonsOf(vm);
  const modsHTML = mods.map((m, mi) => {
    const a = access(me, m), ls = lessonsOf(m), dn = ls.filter(l => done.has(l.id)).length;
    return `<button type="button" class="modbtn ${sel && sel.module_id === m.id ? "here" : ""} ${a.ok ? "" : "locked"}" data-a="viewMod" data-id="${m.id}" aria-pressed="${m.id === vm.id}">
      <span class="n"><span>Modul ${mi + 1}</span>${a.ok ? `<span class="mono">${dn}/${ls.length}</span>` : LOCK}</span><b>${esc(m.title)}</b>
      ${a.ok ? `<span class="track"><i style="width:${ls.length ? dn / ls.length * 100 : 0}%"></i></span>` : `<span class="why">${esc(a.why)}</span>`}</button>`;
  }).join("");
  const where = !va.ok ? `<span class="lock-note" style="display:inline-flex;padding:6px 10px;gap:8px">${LOCK}${esc(va.long)}</span>`
    : sel && sel.module_id === vm.id ? `Du bist bei Lektion ${vls.indexOf(sel) + 1} von ${vls.length}` : sel ? `<button type="button" class="lnk-back" data-a="openLesson" data-id="${sel.id}">Zurück zu Modul ${modIndex(modOf(sel)) + 1}: „${esc(sel.title)}“</button>` : "";
  const steps = vls.length ? vls.map((l, li) => {
    if (!va.ok) return `<button type="button" class="step" disabled><span class="st">${LOCK}</span><span class="tx"><b>${esc(l.title)}</b><span class="mono">${mmss(l.duration_seconds)} min</span></span></button>`;
    const act = sel && l.id === sel.id;
    return `<button type="button" class="step ${done.has(l.id) ? "done" : ""} ${act ? "active" : ""}" data-a="openLesson" data-id="${l.id}" ${act ? 'aria-current="step"' : ""}><span class="st">${done.has(l.id) ? "" : li + 1}</span><span class="tx"><b>${esc(l.title)}</b><span class="mono">${act ? "Aktuell · " : ""}${mmss(l.duration_seconds)} min</span></span></button>`;
  }).join("") : `<p class="empty">In diesem Modul gibt es noch keine Lektionen.</p>`;
  let lessonHTML = "", qaHTML = "";
  if (sel && sel.module_id === vm.id) {
    const isDone = done.has(sel.id), order = allLessons(), nx = order[order.indexOf(sel) + 1];
    const nxt = nx && openFor(me, modOf(nx)) ? nx : null;
    const files = S.D.files.filter(f => f.lesson_id === sel.id);
    const qs = S.D.questions.filter(q => q.user_id === me.id && q.lesson_id === sel.id);
    lessonHTML = `<div class="player">
      <div class="lesson-head lesson-head-top"><span class="muted" style="font-size:13px">Modul ${modIndex(modOf(sel)) + 1} · ${esc(modOf(sel).title)} · Lektion ${vls.indexOf(sel) + 1} von ${vls.length}</span><h2>${esc(sel.title)}</h2></div>
      <div class="screen"${sel.video_id ? ` data-video="${sel.id}"` : ""}>${sel.video_id ? `<p class="soon">Video lädt …</p>` : `<p class="soon">Für diese Lektion gibt es noch kein Video.</p>`}</div>
      <div style="display:flex;flex-direction:column;gap:16px">
        ${sel.points.length ? `<ul class="points">${sel.points.map(p => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
        <div class="actions"><button class="btn ${isDone ? "" : "primary"}" type="button" data-a="toggleDone" data-id="${sel.id}">${isDone ? "✓ Erledigt" : "Als erledigt markieren"}</button>${nxt ? `<button class="btn" type="button" data-a="openLesson" data-id="${nxt.id}">Nächste Lektion</button>` : ""}</div>
        ${files.length ? `<div class="files"><span class="label">Material zur Lektion</span>${files.map(f => `<div class="file"><span class="ext">${esc((f.file_name.split(".").pop() || "").slice(0, 4))}</span><button type="button" data-a="download" data-path="${esc(f.storage_path)}">${esc(f.file_name)}</button></div>`).join("")}</div>` : ""}
      </div></div>`;
    qaHTML = `<div class="qa"><span class="label">Fragen zu dieser Lektion</span>
          ${qs.map(q => `<div class="q"><span class="meta">Du am ${fmt(q.created_at)}</span><span>${esc(q.body)}</span>${q.answer ? `<span class="a">${esc(q.answer)}</span>` : `<span class="meta">Wartet auf Antwort von deinem Coach.</span>`}</div>`).join("")}
          <form data-f="question" data-lesson="${sel.id}" novalidate style="display:flex;flex-direction:column;gap:10px">
            <div class="field"><label class="label" for="qText">Frage an deinen Coach</label><textarea id="qText" name="body" placeholder="Was ist dir bei dieser Lektion unklar?"></textarea></div>
            <div class="actions"><button class="btn" type="submit">Frage senden</button></div>
          </form>
        </div>`;
  }
  return `<section class="view">
    <div class="intro"><h1>${esc(CONFIG.courseTitle)}</h1><div style="max-width:420px">${progressHTML(me)}</div></div>
    <div class="course">
      <div class="mods" role="group" aria-label="Module">${modsHTML}</div>
      ${lessonHTML ? `<div class="course-body"><div class="course-main">${lessonHTML}</div>
        <aside class="course-side"><div class="where"><h2>Modul ${modIndex(vm) + 1}: ${esc(vm.title)}</h2><span class="muted" style="font-size:13px">${where}</span></div><div class="steps">${steps}</div></aside><div class="course-qa">${qaHTML}</div></div>`
      : `<div class="where"><h2>Modul ${modIndex(vm) + 1}: ${esc(vm.title)}</h2><span class="muted" style="font-size:13px">${where}</span></div>
      <div class="steps">${steps}</div>`}
    </div></section>`;
}

/* ---------- Schüler: 1:1s ---------- */
function viewSessions() {
  const me = S.me, l = leftFor(me), up = upcomingOf(me.id), past = sessionsOf(me.id);
  return `<section class="view">
    <div class="intro"><h1>1:1s</h1><p class="muted">Nach jeder Session findest du hier Notizen und Aufgaben.</p></div>
    <div class="card"><div class="left-box"><div class="left-num"><b>${Math.max(0, l)}</b><span>von ${me.package_total} 1:1s übrig</span></div>
        ${me.package_total ? `<div class="left-bar" aria-hidden="true">${Array.from({ length: Math.min(me.package_total, 20) }, (_, i) => `<i class="${i < past.length ? "used" : i < past.length + up.length ? "planned" : ""}"></i>`).join("")}</div>
        <p class="left-cap muted">${past.length} gemacht · ${up.length} geplant · ${Math.max(0, l)} frei</p>` : ""}</div>
      <h2>1:1 anfragen</h2>
      ${l <= 0 ? `<p class="muted">Alle Sessions aus deinem Paket sind verplant. Unten kannst du weitere dazubuchen.</p>`
        : slotPicker()}
    </div>
    ${up.length ? `<span class="label group-label">Geplant</span>${up.map(b => { const t = fmtTs(b.starts_at), canCancel = new Date(b.starts_at).getTime() - Date.now() > CANCEL_AHEAD; return `<article class="card session"><div class="session-meta"><b class="mono">${fmt(t.date)}</b><span class="muted" style="font-size:13px">${t.wd}, ${t.time} Uhr · ${b.minutes || 60} Min.</span>${b.status === "requested" ? `<span class="label muted-tag">Angefragt</span>` : `<span class="label" style="color:var(--accent-hi)">Bestätigt</span>`}</div><h3>${esc(b.topic || "1:1")}</h3>
      ${b.status === "requested" ? `<p class="muted" style="font-size:14px">Wartet auf meine Bestätigung. Du bekommst eine Mail, sobald der Termin fix ist.</p><div class="actions" style="align-items:center">${confirmBtn("bk:" + b.id, "Anfrage zurückziehen", `data-a="bookingCancel" data-id="${b.id}"`)}</div>`
      : `<div class="actions" style="align-items:center"><a class="btn small" href="/termin?t=${t.date.replace(/-/g, "")}T${t.time.replace(":", "")}&d=${b.minutes || 60}&k=s" target="_blank" rel="noopener">In den Kalender</a>${canCancel ? confirmBtn("bk:" + b.id, "Absagen", `data-a="bookingCancel" data-id="${b.id}"`) : `<span class="muted" style="font-size:13px">Absagen ist nur bis 24 Stunden vorher möglich. Schreib mir bitte direkt.</span>`}</div>`}</article>`; }).join("")}` : ""}
    ${extraBox(me, l)}
    <span class="label group-label">Vergangene Sessions</span>
    ${past.length ? past.map(s => `<article class="card session"><div class="session-meta"><b class="mono">${fmt(s.held_on)}</b><span class="muted" style="font-size:13px">${WD[pd(s.held_on).getDay()]}</span></div>
      <h3>${esc(s.topic)}</h3>${s.notes ? `<p class="note" style="white-space:pre-line">${esc(s.notes)}</p>` : ""}
      ${s.session_tasks.length ? `<div class="tasks">${s.session_tasks.map(taskHTML).join("")}</div>` : ""}</article>`).join("") : `<p class="empty">Noch keine Sessions.</p>`}
  </section>`;
}

function extraBox(me, left) {
  if (me.role === "coach" && !S.viewAs) return "";
  const pr = CONFIG.extraSessionPrice || 0, open = S.ui.extraOpen || left <= 0;
  if (!open) return `<div class="extra-line"><span class="muted">Mehr 1:1s gewünscht?</span><button class="btn small" type="button" data-a="extraOpen">Weitere dazubuchen</button></div>`;
  return `<form class="card" data-f="extraReq" novalidate><h2>Weitere 1:1s dazubuchen</h2>
    <p class="muted" style="font-size:15px">Du bekommst die Rechnung von mir per Mail, danach schalte ich die Sessions in deinem Paket frei.${pr ? ` Eine Session kostet ${pr} €.` : ""}</p>
    <div class="extra-pick" role="radiogroup" aria-label="Anzahl">${[1, 2, 4].map((n, i) => `<label class="extra-opt"><input type="radio" name="count" value="${n}" ${i === 0 ? "checked" : ""}><span><b>${n} ${n === 1 ? "Session" : "Sessions"}</b>${pr ? `<small>${n * pr} €</small>` : ""}</span></label>`).join("")}</div>
    <div class="field"><label class="label" for="extraNote">Nachricht (optional)</label><textarea id="extraNote" name="note" maxlength="500" placeholder="z. B. Ich möchte vor der Tour noch zwei Sessions"></textarea></div>
    <div class="actions"><button class="btn primary" type="submit">Anfragen</button>${left > 0 ? `<button class="btn quiet" type="button" data-a="extraOpen">Abbrechen</button>` : ""}</div></form>`;
}
function slotPicker() {
  const free = freeSlots();
  if (!free.length) return `<p class="muted">Gerade sind keine freien Zeiten eingestellt. Schreib mir an <a href="mailto:${esc(CONFIG.contactEmail || "info@saschpak.de")}">${esc(CONFIG.contactEmail || "info@saschpak.de")}</a>, dann finden wir einen Termin.</p>`;
  const pick = S.ui.pickSlot && free.find(x => x.id === S.ui.pickSlot);
  const days = new Map(); free.forEach(x => { const k = dayKey(x.starts_at); if (!days.has(k)) days.set(k, []); days.get(k).push(x); });
  return `<p class="muted" style="font-size:14px">Such dir eine Zeit aus und frag sie an, ich bestätige dir den Termin per Mail. Anfragen geht bis 48 Stunden vorher, absagen bis 24 Stunden vorher.</p>
    <div class="slot-days">${[...days.values()].map(list => `<div class="slot-day"><b>${dayLabel(list[0].starts_at)}</b><div class="slot-times">${list.map(x => `<button type="button" class="slot-btn" data-a="slotPick" data-id="${x.id}" aria-pressed="${pick && pick.id === x.id}">${fmtTs(x.starts_at).time}</button>`).join("")}</div></div>`).join("")}</div>
    ${pick ? `<form class="slot-confirm" data-f="slotBook" novalidate><p><b>${fmtTs(pick.starts_at).wd}, ${fmt(dayKey(pick.starts_at))} um ${fmtTs(pick.starts_at).time} Uhr</b> · ${pick.minutes} Minuten</p>
      <div class="field"><label class="label" for="slotTopic">Worum soll es gehen? (optional)</label><textarea id="slotTopic" name="topic" maxlength="500" placeholder="z. B. Click und Guide fürs neue Set"></textarea></div>
      <div class="actions"><button class="btn primary" type="submit">Anfrage senden</button><button class="btn quiet" type="button" data-a="slotPick" data-id="">Abbrechen</button></div></form>` : ""}`;
}

/* ---------- Schüler: News ---------- */
/* ---------- Downloads ---------- */
const fmtSize = b => !b ? "" : b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
const dlExt = n => (n.split(".").pop() || "").slice(0, 4);
function dlGroups(list) {
  const g = new Map();
  list.forEach(d => { if (!g.has(d.category)) g.set(d.category, []); g.get(d.category).push(d); });
  return [...g.entries()];
}
function viewDownloads() {
  const me = S.me, list = S.D.downloads.filter(d => d.published);
  const can = me.role === "coach" || me.course_access;
  return `<section class="view"><div class="intro"><h1>Downloads</h1><p class="muted">Templates, Max-for-Live-Devices und alles, was du für dein Live-Set brauchst. Lade dir die Dateien herunter und leg sie in deine Ableton User Library.</p></div>
    ${!can ? `<p class="empty">Die Downloads siehst du, sobald dein Coach den Kurs für dich freischaltet.</p>`
      : !list.length ? `<p class="empty">Hier kommen bald die ersten Templates.</p>`
      : dlGroups(list).map(([cat, items]) => `<div class="dl-group"><h2 class="dl-cat">${esc(cat)}</h2>${items.map(d => `<div class="dl-item">
          <span class="dl-ext">${esc(dlExt(d.file_name))}</span>
          <div class="dl-main"><b>${esc(d.title)}</b>${d.description ? `<p>${esc(d.description)}</p>` : ""}<span class="dl-meta">${[d.version ? "Version " + esc(d.version) : "", fmtSize(d.size_bytes), "Stand " + fmtY(d.updated_at)].filter(Boolean).join(" · ")}</span></div>
          <button class="btn primary dl-btn" type="button" data-a="dl" data-id="${d.id}">Herunterladen</button></div>`).join("")}</div>`).join("")}
  </section>`;
}

function viewNews() {
  return `<section class="view"><div class="intro"><h1>News</h1></div>
    ${S.D.news.length ? S.D.news.map(n => `<article class="card news"><span class="label">${fmt(n.published_at)}</span><h3>${esc(n.title)}</h3><p style="white-space:pre-line">${esc(n.body)}</p></article>`).join("") : `<p class="empty">Noch keine News.</p>`}
  </section>`;
}

/* ---------- Konto ---------- */
function viewKonto() {
  const me = S.me;
  return `<section class="view"><div class="intro"><h1>Mein Konto</h1><p class="muted">${esc(me.email)}</p></div>
    <form class="card" data-f="myName" novalidate><h2>Name</h2>
      <div class="field"><label class="label" for="myName">So spricht dich die Plattform an</label><input id="myName" name="name" type="text" autocomplete="name" value="${esc(me.full_name)}"></div>
      <div class="actions"><button class="btn" type="submit">Speichern</button></div></form>
    <form class="card" data-f="myPw" novalidate><h2>Passwort ändern</h2>
      <div class="field"><label class="label" for="myPw">Neues Passwort (mindestens 8 Zeichen)</label><input id="myPw" name="pw" type="password" autocomplete="new-password" minlength="8"></div>
      <div class="field"><label class="label" for="myPw2">Neues Passwort wiederholen</label><input id="myPw2" name="pw2" type="password" autocomplete="new-password" minlength="8"></div>
      <div class="actions"><button class="btn" type="submit">Passwort ändern</button></div></form>
    ${me.role !== "coach" && me.course_access ? `<div class="card"><h2>Dein Zugang</h2><p class="muted" style="font-size:15px">${accessExpired(me) ? `Dein Zugang zum Videokurs ist am <b>${fmtY(accessUntil(me))}</b> abgelaufen.` : `Dein Zugang zum Videokurs läuft bis <b>${fmtY(accessUntil(me))}</b> (${monthsLeftText(me)}).`}</p></div>` : ""}
    <div class="card"><h2>E-Mail-Adresse oder Konto löschen</h2><p class="muted" style="font-size:14px">Wenn du deine E-Mail-Adresse ändern oder dein Konto löschen möchtest, schreib bitte deinem Coach.</p></div>
  </section>`;
}

/* ---------- Admin ---------- */
const students = () => S.D.profiles.filter(p => p.role === "student");
function viewAdmin() {
  const openQ = S.D.questions.filter(q => !q.answer).length;
  const wlN = (S.D.waitlist || []).filter(w => w.status === "waiting").length;
  const pendingReq = S.D.bookings.filter(b => b.status === "requested" && new Date(b.starts_at) > new Date()).length;
  const tabs = [["home", "Übersicht"], ["warteliste", "Warteliste" + (wlN ? `<span class="count">${wlN}</span>` : "")], ["users", "Schüler"], ["slots", "1:1-Zeiten" + (pendingReq ? `<span class="count">${pendingReq}</span>` : "")], ["fragen", "Fragen" + (openQ ? `<span class="count">${openQ}</span>` : "")], ["stats", "Statistik"], ["kurs", "Kurs"], ["downloads", "Downloads"], ["news", "News"]];
  const AV = { home: adminHome, warteliste: adminWaitlist, stats: adminStats, users: adminUsers, kurs: adminKurs, slots: adminSlots, downloads: adminDownloads, fragen: adminFragen, news: adminNews };
  if (!AV[S.ui.tab]) S.ui.tab = "home";
  const body = AV[S.ui.tab]();
  return `<section class="view">
    <div class="intro"><span class="label">Nur für dich als Coach sichtbar</span><h1>Admin</h1></div>
    <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button type="button" role="tab" data-a="tab" data-v="${k}" aria-selected="${S.ui.tab === k}">${t}</button>`).join("")}</div>
    ${body}</section>`;
}

function adminHome() {
  const st = students(), openQ = S.D.questions.filter(q => !q.answer);
  const up = S.D.bookings.filter(b => b.status === "booked" && new Date(b.starts_at) >= new Date());
  const week = up.filter(b => new Date(b.starts_at) <= new Date(Date.now() + 7 * 864e5));
  const todos = [];
  const wlW = (S.D.waitlist || []).filter(w => w.status === "waiting").length;
  const reqN = S.D.bookings.filter(b => b.status === "requested" && new Date(b.starts_at) > new Date()).length;
  if (reqN) todos.push({ kind: "1:1", text: `${reqN} ${reqN === 1 ? "1:1-Anfrage wartet" : "1:1-Anfragen warten"} auf deine Bestätigung.`, a: `data-a="tab" data-v="slots"`, btn: "Ansehen" });
  if (wlW) todos.push({ kind: "Warteliste", text: `${wlW} ${wlW === 1 ? "Person wartet" : "Personen warten"} auf ein Kennenlerngespräch.`, a: `data-a="tab" data-v="warteliste"`, btn: "Ansehen" });
  openQ.forEach(q => todos.push({ kind: "Frage", text: `${esc(profileName(q.user_id))}: ${q.lesson_id && getLesson(q.lesson_id) ? "Lektion „" + esc(getLesson(q.lesson_id).title) + "“" : "Allgemeine Frage"}`, a: `data-a="tab" data-v="fragen"`, btn: "Beantworten" }));
  st.forEach(p => {
    const u = `data-a="openUser" data-id="${p.id}"`;
    if (!p.invited) todos.push({ kind: "Neu", text: `${esc(p.full_name || p.email)} hat sich ohne Einladung registriert.`, a: u, btn: "Ansehen" });
    else if (leftFor(p) <= 0 && p.package_total > 0) todos.push({ kind: "Paket", text: `${esc(p.full_name || p.email)} hat alle 1:1s genutzt. Neues Paket anbieten?`, a: u, btn: "Öffnen" });
    const ss = sessionsOf(p.id);
    if (p.invited && !upcomingOf(p.id).length && ss.length && ss[0].held_on < addDays(today(), -21) && leftFor(p) > 0) todos.push({ kind: "Kontakt", text: `${esc(p.full_name || p.email)} hatte seit ${fmt(ss[0].held_on)} kein 1:1.`, a: u, btn: "Öffnen" });
    if (p.course_access && p.invited && progressOf(p.id).size === 0 && p.started_at <= addDays(today(), -3) && allLessons().length) todos.push({ kind: "Kurs", text: `${esc(p.full_name || p.email)} hat noch keine Lektion abgeschlossen.`, a: u, btn: "Öffnen" });
    modsSorted().forEach((m, mi) => {
      if (mi === 0 || m.drip_type !== "manual" || !p.course_access || access(p, m).ok) return;
      const prev = lessonsOf(modsSorted()[mi - 1]), dn = progressOf(p.id);
      if (prev.length && prev.every(l => dn.has(l.id))) todos.push({ kind: "Freischalten", text: `${esc(p.full_name || p.email)} ist bereit für Modul ${mi + 1} „${esc(m.title)}“.`, a: u, btn: "Öffnen" });
    });
  });
  return `<div class="stats">${[[st.length, "Schüler"], [week.length, "Termine in 7 Tagen"], [openQ.length, "Offene Fragen"], [st.filter(p => p.invited).reduce((a, p) => a + Math.max(0, leftFor(p)), 0), "Offene 1:1s gesamt"]].map(([v, t]) => `<div class="stat"><b>${v}</b><span>${t}</span></div>`).join("")}</div>
    ${(() => {
      const calls = (S.D.waitlist || []).filter(w => w.status === "waiting" && w.contact_stage === "termin" && w.call_at && new Date(w.call_at) >= new Date(Date.now() - 2 * 3600e3)).sort((a, b) => String(a.call_at).localeCompare(String(b.call_at)));
      if (!calls.length) return "";
      return `<div class="card"><div class="book-head"><h2>Nächste Kennenlerngespräche</h2><button class="btn small quiet" type="button" data-a="tab" data-v="warteliste">Warteliste</button></div>${calls.map(w => { const t = fmtTs(w.call_at); return `<div class="call-row"><div class="call-when"><b>${t.wd.slice(0, 2)} ${fmt(t.date)}</b><span>${t.time} Uhr</span></div><div class="call-who"><b>${esc(wlName(w))}</b>${w.full_name ? `<span class="muted">${esc(w.email)}</span>` : ""}${w.reach ? `<span class="reach-tag">${reachLink(w.reach)}</span>` : ""}${w.contact_note ? `<p>${esc(w.contact_note)}</p>` : ""}</div></div>`; }).join("")}</div>`;
    })()}
    <div class="card"><h2>Zu erledigen</h2><div>${todos.length ? todos.map(t => `<div class="todo"><div class="what"><span class="kind">${t.kind}</span><span>${t.text}</span></div>${t.link ? `<a class="btn small" ${t.a}>${t.btn}</a>` : `<button class="btn small" type="button" ${t.a}>${t.btn}</button>`}</div>`).join("") : `<p class="empty">Alles erledigt.</p>`}</div>${preLaunch() ? `<p class="muted" style="font-size:13px">Bis zum Kursstart sehen Teilnehmer eine Startseite mit Countdown. <a href="#bald">Ansehen</a></p>` : ""}</div>
    <div class="card"><h2>Nächste Termine</h2><div>${up.length ? up.map(b => { const t = fmtTs(b.starts_at); return `<div class="todo"><div class="what"><span class="kind mono" style="color:var(--fg)">${fmt(t.date)} ${t.time}</span><span><b>${esc(profileName(b.user_id))}</b>${b.topic ? " · " + esc(b.topic) : ""}</span></div><button class="btn small quiet" type="button" data-a="openUser" data-id="${b.user_id}">Schüler öffnen</button></div>`; }).join("") : `<p class="empty">Keine Termine gebucht.</p>`}</div></div>`;
}

function adminStats() {
  const range = S.ui.statRange || 30, days = [];
  // „24 Std.“ (range 1): stündliche Zahlen der letzten 24 Stunden statt Tagessummen
  const h24 = range === 1 && S.D.hourly != null;
  const hourKey = t => { const d = new Date(t); d.setMinutes(0, 0, 0); return d.getTime(); };
  let first, visits, wl, perDay, fnRows = null;
  if (h24) {
    const nowH = hourKey(Date.now());
    for (let i = 23; i >= 0; i--) days.push(nowH - i * 3600e3);
    first = days[0];
    const hr = S.D.hourly.filter(x => hourKey(x.hour) >= first);
    visits = hr.filter(x => x.step === "besuch").map(x => ({ day: hourKey(x.hour), source: x.source, device: x.device, views: x.n }));
    fnRows = hr.filter(x => x.step !== "besuch").map(x => ({ day: hourKey(x.hour), source: x.source, device: x.device, step: x.step, n: x.n }));
    wl = (S.D.waitlist || []).filter(w => new Date(w.created_at).getTime() >= first);
    perDay = days.map(d => ({ d, v: visits.filter(x => x.day === d).reduce((a, x) => a + x.views, 0), s: wl.filter(w => hourKey(w.created_at) === d).length }));
  } else {
    for (let i = range - 1; i >= 0; i--) days.push(addDays(today(), -i));
    first = days[0];
    visits = (S.D.visits || []).filter(v => v.day >= first);
    wl = (S.D.waitlist || []).filter(w => iso(new Date(w.created_at)) >= first);
    perDay = days.map(d => ({ d, v: visits.filter(x => x.day === d).reduce((a, x) => a + x.views, 0), s: wl.filter(w => iso(new Date(w.created_at)) === d).length }));
  }
  const hh = d => String(new Date(d).getHours()).padStart(2, "0");
  const totV = perDay.reduce((a, x) => a + x.v, 0), totS = wl.length;
  const mob = visits.filter(x => x.device === "mobil").reduce((a, x) => a + x.views, 0);
  const booked = (S.D.waitlist || []).filter(w => w.status === "invited").length;
  const pct = (a, b) => b ? (Math.round(a / b * 1000) / 10).toString().replace(".", ",") + " %" : "–";
  const srcs = {};
  visits.forEach(x => { (srcs[x.source] = srcs[x.source] || { v: 0, s: 0 }).v += x.views; });
  wl.forEach(w => { const k = w.source || "unbekannt"; (srcs[k] = srcs[k] || { v: 0, s: 0 }).s += 1; });
  const srcRows = Object.entries(srcs).sort((a, b) => b[1].v - a[1].v || b[1].s - a[1].s);
  // Säulendiagramm
  const W = 760, H = 220, pl = 36, pr = 8, pt = 12, pb = 26, cw = W - pl - pr, ch = H - pt - pb;
  const maxV = Math.max(1, ...perDay.map(x => x.v));
  const step = maxV <= 5 ? 1 : maxV <= 10 ? 2 : maxV <= 25 ? 5 : maxV <= 50 ? 10 : maxV <= 100 ? 20 : Math.pow(10, Math.floor(Math.log10(maxV))) * (maxV / Math.pow(10, Math.floor(Math.log10(maxV))) > 5 ? 2 : 1);
  const top = Math.ceil(maxV / step) * step, ticks = [];
  for (let t = 0; t <= top; t += step) ticks.push(t);
  const slot = cw / days.length, bw = Math.max(2, Math.min(24, slot - 2));
  const y = v => pt + ch - v / top * ch;
  const labelEvery = h24 ? 3 : days.length <= 7 ? 1 : days.length <= 31 ? 7 : 14;
  const bars = perDay.map((x, i) => {
    const cx = pl + slot * i + slot / 2, h = x.v / top * ch, r = Math.min(4, bw / 2, h);
    const yTop = pt + ch - h, x0 = cx - bw / 2;
    const path = h > 0 ? `M${x0},${pt + ch} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + bw - r} Q${x0 + bw},${yTop} ${x0 + bw},${yTop + r} V${pt + ch} Z` : "";
    const tip = `${h24 ? `${WD[new Date(x.d).getDay()].slice(0, 2)}, ${hh(x.d)}–${hh(x.d + 3600e3)} Uhr` : `${WD[pd(x.d).getDay()].slice(0, 2)}, ${fmt(x.d)}`} · ${x.v} ${x.v === 1 ? "Besuch" : "Besuche"} · ${x.s} ${x.s === 1 ? "Eintrag" : "Einträge"}`;
    return `<g class="bar" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip)}"><rect x="${pl + slot * i}" y="${pt}" width="${slot}" height="${ch}" fill="transparent"/>${path ? `<path d="${path}" fill="var(--btn)"/>` : ""}${(days.length - 1 - i) % labelEvery === 0 ? `<text x="${cx}" y="${H - 8}" text-anchor="middle">${h24 ? hh(x.d) + " h" : fmt(x.d)}</text>` : ""}</g>`;
  }).join("");
  const grid = ticks.map(t => `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}"/><text x="${pl - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join("");
  const base = location.origin + location.pathname;
  return `<p class="live-note"><span class="live-dot" aria-hidden="true"></span>Live: aktualisiert sich alle 15 Sekunden</p><div class="tabs" role="tablist" aria-label="Zeitraum">${[...(S.D.hourly != null ? [[1, "24 Std."]] : []), [7, "7 Tage"], [30, "30 Tage"], [90, "90 Tage"]].map(([v, t]) => `<button type="button" data-a="statRange" data-v="${v}" aria-selected="${range === v}">${t}</button>`).join("")}</div>
    <div class="stats">${[[totV.toLocaleString("de-DE"), "Besuche"], [totS, "Einträge Warteliste"], [pct(totS, totV), "Eintragsquote"], [booked, "Buchungen gesamt"]].map(([v, t]) => `<div class="stat"><b>${v}</b><span>${t}</span></div>`).join("")}</div>
    <div class="card"><div class="book-head"><h2>Besuche pro ${h24 ? "Stunde" : "Tag"}</h2><span class="muted" style="font-size:13px">${totV ? `${pct(mob, totV)} vom Handy` : ""}</span></div>
      ${totV ? `<div class="chart-wrap"><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${h24 ? "Besuche pro Stunde in den letzten 24 Stunden" : `Besuche pro Tag in den letzten ${range} Tagen`}">${grid}${bars}</svg><div class="chart-tip" id="chartTip" hidden></div></div>
      <details class="tbl"><summary>Als Tabelle anzeigen</summary><div class="table-wrap"><table><thead><tr><th>${h24 ? "Stunde" : "Tag"}</th><th>Besuche</th><th>Einträge</th></tr></thead><tbody>${perDay.slice().reverse().map(x => `<tr><td>${h24 ? `${WD[new Date(x.d).getDay()].slice(0, 2)} ${hh(x.d)}–${hh(x.d + 3600e3)} Uhr` : fmtY(x.d)}</td><td>${x.v}</td><td>${x.s}</td></tr>`).join("")}</tbody></table></div></details>`
      : `<p class="empty">Noch keine Besuche in diesem Zeitraum. Sobald jemand die Startseite öffnet, erscheint er hier. Deine eigenen Besuche als Coach werden auf diesem Gerät nicht mitgezählt.</p>`}
    </div>
    ${h24 && S.D.hourly.length && hourKey(S.D.hourly[0].hour) > first ? `<p class="muted" style="font-size:13px">Stündlich gezählt wird seit ${fmt(iso(new Date(S.D.hourly[0].hour)))} ${hh(hourKey(S.D.hourly[0].hour))} Uhr.</p>` : ""}
    ${funnelCard(first, visits, wl, pct, fnRows)}
    <div class="card"><h2>Woher kommen die Leute?</h2>
      ${srcRows.length ? `<div class="table-wrap" style="background:var(--bg)"><table><thead><tr><th>Quelle</th><th>Besuche</th><th>Einträge</th><th>Quote</th></tr></thead><tbody>${srcRows.map(([k, x]) => `<tr><td>${esc(k)}</td><td>${x.v}</td><td>${x.s}</td><td>${pct(x.s, x.v)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">Noch keine Daten.</p>`}
      <p class="muted" style="font-size:14px">Damit du siehst, was funktioniert, häng an deine Links eine Quelle an. Instagram gibt die Herkunft oft nicht weiter.</p>
      <div class="src-links">${["story", "reel", "bio", "whatsapp"].map(k => `<div class="copyrow"><code>${esc(base)}?von=${k}</code><button class="btn small" type="button" data-a="copyText" data-t="${esc(base)}?von=${k}">Kopieren</button></div>`).join("")}</div>
    </div>
    <div class="card"><h2>Eigene Besuche</h2>
      <p class="muted" style="font-size:14px">${noTrack() ? "Dieses Gerät wird nicht mitgezählt. " : ""}Öffne diesen Link einmal auf jedem Gerät, mit dem du dir die Seite ansiehst. Danach zählen deine Besuche dort nicht mehr mit. Instagram und WhatsApp haben eigene Browser: Öffne den Link am besten auch dort einmal, zum Beispiel indem du ihn dir selbst schickst.</p>
      <div class="copyrow"><code>${esc(base)}#nicht-zaehlen</code><button class="btn small" type="button" data-a="copyText" data-t="${esc(base)}#nicht-zaehlen">Kopieren</button></div>
      <div class="actions" style="align-items:center">${confirmBtn("vsdirekt", "Nur „direkt“ zurücksetzen", `data-a="statReset" data-v="direkt"`)}${confirmBtn("vsall", "Alle Besuche zurücksetzen", `data-a="statReset" data-v=""`)}</div>
      <p class="muted" style="font-size:13px">Zurücksetzen löscht nur die gezählten Besuche. Die Warteliste bleibt unverändert.</p>
    </div>`;
}

function funnelCard(first, visits, wl, pct, override) {
  if (S.D.funnel == null) return "";
  const all = override || S.D.funnel;
  const src = S.ui.funnelSrc || "", rows = all.filter(x => x.day >= first && (!src || x.source === src));
  const n = k => rows.filter(x => x.step === k).reduce((a, x) => a + x.n, 0);
  const since = override ? null : S.D.funnel.length ? S.D.funnel.reduce((a, x) => x.day < a ? x.day : a, S.D.funnel[0].day) : null;
  const v = visits.filter(x => (!src || x.source === src) && (!since || x.day >= since)).reduce((a, x) => a + x.views, 0);
  const signups = wl.filter(w => (!src || (w.source || "unbekannt") === src) && (!since || iso(new Date(w.created_at)) >= since)).length;
  const main = [["Besuche", v], ["Länger als 10 Sekunden", n("zeit_10s")], ["Länger als 30 Sekunden", n("zeit_30s")], ["Formular gesehen", n("formular")], ["Angefangen zu tippen", n("tippen")], ["Auf „Eintragen“ getippt", n("abgeschickt")], ["Eingetragen", signups]];
  const extra = [["Video gestartet", n("video")], ["Preis angesehen", n("preis")], ["Halbe Seite gescrollt", n("scroll_50")], ["Bis ans Ende gescrollt", n("scroll_90")], ["Kursmodule aufgeklappt", n("module")], ["FAQ geöffnet", n("faq")], ["Fehler beim Eintragen", n("fehler")]];
  const srcs = [...new Set(all.map(x => x.source))].sort();
  const bar = ([label, val]) => `<div class="fn-row"><span class="fn-l">${label}</span><span class="fn-bar"><i style="width:${v ? Math.min(100, val / v * 100) : 0}%"></i></span><span class="fn-n">${val}</span><span class="fn-p">${pct(val, v)}</span></div>`;
  return `<div class="card"><div class="book-head"><h2>Wo springen die Leute ab?</h2><span class="muted" style="font-size:13px">${since ? "gemessen seit " + fmt(since) : ""}</span></div>
    ${srcs.length > 1 ? `<div class="tabs" role="tablist" aria-label="Quelle">${[["", "Alle"], ...srcs.map(x => [x, x])].map(([k, t]) => `<button type="button" data-a="funnelSrc" data-v="${esc(k)}" aria-selected="${src === k}">${esc(t)}</button>`).join("")}</div>` : ""}
    ${since || (override && v) ? `<div class="fn">${main.map(bar).join("")}</div><p class="label group-label" style="margin-top:6px">Was sie sich angesehen haben</p><div class="fn">${extra.map(bar).join("")}</div>`
      : `<p class="empty">Ab jetzt wird anonym gezählt, wie weit Besucher auf der Startseite kommen: wie lange sie bleiben, ob sie das Formular sehen, anfangen zu tippen, das Video starten. Sobald die ersten Besuche da sind, erscheint hier die Auswertung.</p>`}
    <p class="muted" style="font-size:13px">Prozent jeweils von allen Besuchen im Zeitraum. Ohne Cookies, nur ${override ? "Stundensummen" : "Tagessummen"}.</p>
  </div>`;
}

const STAGES = [["", "Noch nicht angeschrieben"], ["angefragt", "Termin angefragt"], ["termin", "Termin steht"], ["gefuehrt", "Gespräch geführt"], ["keine_antwort", "Keine Antwort"], ["abgesagt", "Abgesagt"], ["unzustellbar", "Mail kommt nicht an"]];
const stageLabel = k => (STAGES.find(x => x[0] === k) || STAGES[0])[1];
const toLocalInput = ts => { if (!ts) return ""; const d = new Date(ts); const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
function stageTag(w) {
  const k = w.contact_stage || "";
  if (!k) return "";
  const cls = k === "termin" || k === "gefuehrt" ? "ok-tag" : k === "unzustellbar" || k === "abgesagt" ? "err-tag" : "muted-tag";
  const extra = k === "termin" && w.call_at ? (() => { const t = fmtTs(w.call_at); return ` ${t.wd} ${fmt(t.date)} ${t.time}`; })() : k === "angefragt" && w.contact_at ? ` ${fmt(w.contact_at)}` : "";
  return `<span class="${cls}">${esc(stageLabel(k))}${esc(extra)}</span>`;
}
function offerBox(w) {
  if (!S.D.offers || w.status === "removed") return "";
  const o = S.D.offers.filter(x => x.waitlist_id === w.id).slice(-1)[0];
  const editing = S.ui.offerEdit && (S.ui.offerEdit === w.id || (o && S.ui.offerEdit === o.id));
  if (editing) {
    const D0 = CONFIG.offerDefaults || {};
    const v = o || { name: firstName(w.full_name), note: "", plan: [], full_price: D0.full || 0, full_was: D0.was || 0, full_label: D0.label || "", single_price: D0.single || 0, valid_until: addDays(today(), D0.days || 6) };
    return `<form class="offer-form" data-f="offerEdit" data-wid="${w.id}" data-oid="${o ? o.id : ""}" novalidate>
      <b>${o ? "Angebot bearbeiten" : "Angebot erstellen"}</b>
      <div class="form-grid"><div class="field"><label class="label" for="of-n-${w.id}">Vorname</label><input id="of-n-${w.id}" name="name" type="text" maxlength="80" value="${esc(v.name)}"></div>
      <div class="field"><label class="label" for="of-u-${w.id}">Gilt bis</label><input id="of-u-${w.id}" name="until" type="date" value="${esc(v.valid_until || "")}"></div></div>
      <div class="field"><label class="label" for="of-t-${w.id}">Persönliche Notiz</label><textarea id="of-t-${w.id}" name="note" rows="3" maxlength="1500" placeholder="Danke für das gute Gespräch! …">${esc(v.note)}</textarea></div>
      <div class="field"><label class="label" for="of-p-${w.id}">Das nehmen wir uns vor (eine Zeile pro Punkt, „Titel: Beschreibung“)</label><textarea id="of-p-${w.id}" name="plan" rows="4">${esc(planText(v.plan))}</textarea></div>
      <label class="inline-check" for="of-fo-${w.id}"><input class="check" id="of-fo-${w.id}" name="fullOn" type="checkbox" ${v.full_price ? "checked" : ""} style="margin:0"><b>Komplettes Coaching anbieten</b></label>
      <div class="form-grid"><div class="field"><label class="label" for="of-f-${w.id}">Preis insgesamt, €</label><input id="of-f-${w.id}" name="full" type="number" min="0" step="1" value="${v.full_price || D0.full || 0}"></div>
      <div class="field"><label class="label" for="of-w-${w.id}">Durchgestrichen, € (0 = ohne)</label><input id="of-w-${w.id}" name="was" type="number" min="0" step="1" value="${v.full_was}"></div></div>
      <div class="form-grid"><div class="field"><label class="label" for="of-o-${w.id}">Preis bei Einmalzahlung, € (0 = gleicher Preis)</label><input id="of-o-${w.id}" name="once" type="number" min="0" step="1" value="${v.once_price || 0}"></div>
      <div class="field"><label class="label" for="of-m-${w.id}">Raten (Monate, 0 = ${CONFIG.offerMonths || 4})</label><input id="of-m-${w.id}" name="months" type="number" min="0" max="12" step="1" value="${v.months || 0}"></div></div>
      <div class="field"><label class="label" for="of-l-${w.id}">Hinweis über dem Coaching</label><input id="of-l-${w.id}" name="label" type="text" maxlength="60" value="${esc(v.full_label)}"></div>
      <label class="inline-check" for="of-so-${w.id}"><input class="check" id="of-so-${w.id}" name="singleOn" type="checkbox" ${v.single_price ? "checked" : ""} style="margin:0"><b>Einzelstunden anbieten</b></label>
      <div class="field"><label class="label" for="of-s-${w.id}">Preis pro Stunde, €</label><input id="of-s-${w.id}" name="single" type="number" min="0" step="1" value="${v.single_price || D0.single || 0}"></div>
      <div class="actions"><button class="btn primary small" type="submit">Speichern</button><button class="btn quiet small" type="button" data-a="offerOpen" data-id="">Abbrechen</button></div></form>`;
  }
  if (!o) return ["gefuehrt", "termin"].includes(w.contact_stage) && w.status === "waiting" ? `<div class="actions"><button class="btn small" type="button" data-a="offerOpen" data-id="${w.id}">Angebot erstellen</button></div>` : "";
  const expired = o.status === "offen" && o.valid_until && o.valid_until < today();
  const payTxt = o.pay_mode === "raten" ? " · in Raten" : o.pay_mode === "einmal" ? " · einmalig" : "";
  const st = o.status === "coaching" ? `<span class="ok-tag">Coaching angenommen ${(o.answered_at ? fmt(o.answered_at) : "")}${payTxt}</span>`
    : o.status === "einzelstunde" ? `<span class="ok-tag">Einzelstunde angefragt ${(o.answered_at ? fmt(o.answered_at) : "")}</span>`
    : expired ? `<span class="err-tag">Angebot abgelaufen ${fmt(o.valid_until)}</span>`
    : `<span class="muted-tag">Angebot offen${o.valid_until ? " bis " + fmt(o.valid_until) : ""}</span><span class="muted" style="font-size:13px">${esc(viewsText(o))}</span>`;
  return `<div class="offer-line"><span class="muted" style="font-size:13px">Angebot</span>${st}<span class="actions"><button class="btn small" type="button" data-a="offerCopy" data-t="${o.slug || o.token}">Link kopieren</button><a class="btn small quiet" href="#angebot-${o.slug || o.token}" target="_blank" rel="noopener">Ansehen</a>${o.status === "offen" ? `<button class="btn small quiet" type="button" data-a="offerOpen" data-id="${o.id}">Bearbeiten</button>` : ""}${confirmBtn("ofdel:" + o.id, "Angebot löschen", `data-a="offerDelete" data-id="${o.id}"`)}</span></div>`;
}
function stageControls(w) {
  if (w.status !== "waiting" || !("contact_stage" in w)) return "";
  return `<div class="wl-ctrl"><label class="muted" for="st-${w.id}">Status</label><select id="st-${w.id}" data-stage="${w.id}">${STAGES.map(([k, t]) => `<option value="${k}" ${(w.contact_stage || "") === k ? "selected" : ""}>${t}</option>`).join("")}</select>
    ${w.contact_stage === "termin" ? `<input type="datetime-local" data-callat="${w.id}" value="${toLocalInput(w.call_at)}" aria-label="Termin">` : ""}</div>${einzelCtrl(w)}`;
}
function einzelCtrl(w) {
  const o = offerOf(w);
  if (!o || o.status !== "einzelstunde") return "";
  const at = w.call_at && o.answered_at && new Date(w.call_at) > new Date(o.answered_at) ? w.call_at : null;
  return `<div class="wl-ctrl"><label class="muted" for="ez-${w.id}">Termin Einzelstunde</label><input id="ez-${w.id}" type="datetime-local" data-callat="${w.id}" value="${toLocalInput(at)}"><span class="muted" style="font-size:13px">Belegt keinen Teilnehmerplatz.</span></div>`;
}

/* Wo steht jemand gerade, und was ist als Nächstes zu tun? */
const DAY = 864e5;
const daysSince = ts => ts ? Math.floor((Date.now() - new Date(ts).getTime()) / DAY) : null;
const sinceText = ts => { const n = daysSince(ts); return n == null ? "" : n <= 0 ? "heute" : n === 1 ? "seit gestern" : `seit ${n} Tagen`; };
// Early-Bird beim „Platz zusagen“: aus dem Angebot übernehmen (durchgestrichener Preis = Early-Bird), sonst nach freien Plätzen
function ebDefault(w) {
  const slots = S.D.ebSlots || 3, used = (S.D.waitlist || []).filter(x => x.early_bird && x.id !== w.id).length;
  const o = offerOf(w);
  const want = o ? o.full_was > 0 : (w.early_bird || used < slots);
  return { want: !!CONFIG.earlyBirdPriceHeadline && want && (w.early_bird || used < slots), free: Math.max(0, slots - used), fromOffer: !!o };
}
const viewsOf = o => (S.D.offerViews || []).filter(v => v.offer_id === o.id);
const whenText = ts => { const t = fmtTs(ts), d = Math.round((pd(today()) - pd(t.date)) / 864e5); return (d === 0 ? "heute" : d === 1 ? "gestern" : `${t.wd.slice(0, 2)} ${fmt(t.date)}`) + " " + t.time; };
const viewsText = o => { const v = viewsOf(o); if (!v.length) return o.viewed_at ? "angesehen" : "noch nicht angesehen"; return `${v.length}× angesehen, zuletzt ${whenText(v[v.length - 1].at)}`; };
const offerOf = w => (S.D.offers || []).filter(x => x.waitlist_id === w.id).slice(-1)[0];
function wlPhase(w) {
  if (w.status === "removed") return { key: "entfernt", label: "Entfernt", cls: "muted-tag" };
  if (w.status === "invited") {
    const reg = S.D.profiles.some(p => p.email.toLowerCase() === w.email);
    return { key: "platz", label: "Platz zugesagt", cls: "ok-tag", next: reg ? "Konto erstellt" : "Konto noch nicht erstellt", urgent: false };
  }
  const o = offerOf(w);
  if (o) {
    if (o.status === "coaching") return { key: "angebot", label: "Angebot angenommen", cls: "ok-tag", since: o.answered_at, next: o.pay_mode === "einmal" ? "Rechnung über den Gesamtbetrag, Platz zusagen" : o.pay_mode === "raten" ? "Rechnung für die Anzahlung, Platz zusagen" : "Rechnung schicken, Platz zusagen", urgent: true };
    if (o.status === "einzelstunde") {
      // Termin der Einzelstunde = call_at nach der Antwort aufs Angebot (der alte Wert ist das Kennenlerngespräch)
      const at = w.call_at && o.answered_at && new Date(w.call_at) > new Date(o.answered_at) ? w.call_at : null;
      if (!at) { const n = daysSince(o.answered_at); return { key: "einzel", label: "Einzelstunde", cls: "ok-tag", since: o.answered_at, next: "Termin für die Einzelstunde ausmachen", urgent: n != null && n >= 2 }; }
      const t = fmtTs(at), past = new Date(at) < new Date(), isToday = t.date === today();
      return { key: "einzel", label: "Einzelstunde", cls: "ok-tag", next: past ? `Gehalten am ${fmt(t.date)}` : `Termin ${t.wd.slice(0, 2)} ${fmt(t.date)} · ${t.time}${isToday ? " (heute)" : ""}`, urgent: isToday && !past };
    }
    const exp = o.valid_until && o.valid_until < today();
    if (exp) return { key: "angebot", label: "Angebot abgelaufen", cls: "err-tag", since: o.valid_until, next: "Nachfragen oder abschließen" };
    const left = o.valid_until ? Math.round((pd(o.valid_until) - pd(today())) / DAY) : null;
    return { key: "angebot", label: "Angebot offen", cls: "muted-tag", since: o.created_at,
      next: viewsText(o) + (left != null ? ` · noch ${left === 0 ? "heute" : left === 1 ? "1 Tag" : left + " Tage"}` : ""), urgent: left != null && left <= 1 };
  }
  const k = w.contact_stage || "";
  if (k === "") return { key: "neu", label: "Neu", cls: "muted-tag", since: w.created_at, next: w.confirmed_at ? "Zum Gespräch einladen" : "Adresse noch nicht bestätigt" };
  if (k === "angefragt") { const n = daysSince(w.contact_at); return { key: "angefragt", label: "Angefragt", cls: "muted-tag", since: w.contact_at, next: n >= 2 ? "Keine Antwort: nachhaken" : "Wartet auf Antwort", urgent: n >= 2 }; }
  if (k === "termin") {
    if (!w.call_at) return { key: "termin", label: "Termin steht", cls: "ok-tag", next: "Uhrzeit eintragen" };
    const t = fmtTs(w.call_at), past = new Date(w.call_at) < new Date(), isToday = t.date === today();
    return { key: "termin", label: `Termin ${t.wd.slice(0, 2)} ${fmt(t.date)} · ${t.time}`, cls: "ok-tag", next: past ? "Gespräch geführt? Status setzen" : isToday ? "Heute!" : "Gespräch vorbereiten", urgent: past || isToday };
  }
  if (k === "gefuehrt") return { key: "gefuehrt", label: "Gespräch geführt", cls: "ok-tag", since: w.contact_at, next: "Angebot schicken", urgent: true };
  return { key: "inaktiv", label: stageLabel(k), cls: k === "keine_antwort" ? "muted-tag" : "err-tag", since: w.contact_at, next: "" };
}

/* Verlauf: alles, was mit einer Person passiert ist, neueste zuerst */
const EV_STATUS = { "": "Status zurückgesetzt", angefragt: "Zum Gespräch eingeladen", termin: "Termin vereinbart", gefuehrt: "Gespräch geführt", keine_antwort: "Keine Antwort", abgesagt: "Abgesagt", unzustellbar: "Mail kommt nicht an", platz_zugesagt: "Platz zugesagt" };
const EV_KIND = { mail_raus: "Mail", antwort: "Antwort", status: "", anruf: "Anruf", notiz: "Notiz" };
function wlTimeline(w) {
  const ev = [{ at: w.created_at, t: "Auf die Warteliste eingetragen", d: w.source ? "über " + w.source : "" }];
  if (w.confirmed_at) ev.push({ at: w.confirmed_at, t: "Adresse bestätigt" });
  (S.D.mailLogAll || []).filter(m => m.to_email === w.email).forEach(m => ev.push({ at: m.created_at, t: "Mail: " + (MAIL_KIND[m.kind] || m.kind), d: m.subject, bad: m.status !== "gesendet" }));
  (S.D.events || []).filter(e => e.waitlist_id === w.id).forEach(e => ev.push({ at: e.at, t: e.kind === "status" ? (EV_STATUS[e.text] || e.text) : e.text, icon: EV_KIND[e.kind], by: e.by_whom === "claude" ? "Claude" : "" }));
  const o = offerOf(w);
  if (o) {
    ev.push({ at: o.created_at, t: "Angebot erstellt", d: o.valid_until ? "gilt bis " + fmt(o.valid_until) : "" });
    const vs = viewsOf(o);
    if (vs.length) vs.forEach(v => ev.push({ at: v.at, t: "Angebot angesehen" + (v.device === "mobil" ? " (Handy)" : v.device === "desktop" ? " (Computer)" : "") }));
    else if (o.viewed_at) ev.push({ at: o.viewed_at, t: "Angebot angesehen" });
    if (o.answered_at) ev.push({ at: o.answered_at, t: o.status === "coaching" ? "Angebot angenommen" + (o.pay_mode === "raten" ? " (Zahlung in Raten)" : o.pay_mode === "einmal" ? " (Zahlung einmalig)" : "") : "Einzelstunde angefragt", good: true });
  }
  if (w.contact_stage === "termin" && w.call_at && new Date(w.call_at) > new Date()) ev.push({ at: w.call_at, t: "Kennenlerngespräch", future: true });
  ev.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return `<ol class="wl-tl">${ev.map(e => { const t = fmtTs(e.at); return `<li class="${e.future ? "is-future" : ""}${e.bad ? " is-bad" : ""}${e.good ? " is-good" : ""}"><span class="wl-tl-when">${fmt(t.date)} <small>${t.time}</small></span><span class="wl-tl-what"><span>${e.icon ? `<i>${e.icon}:</i> ` : ""}${esc(e.t)}${e.by ? ` <i>· ${e.by}</i>` : ""}</span>${e.d ? `<small>${esc(e.d)}</small>` : ""}${e.bad ? `<small class="err">nicht verschickt</small>` : ""}</span></li>`; }).join("")}</ol>`;
}

function adminWaitlist() {
  const all = S.D.waitlist || [], waiting = all.filter(w => w.status === "waiting"), invited = all.filter(w => w.status === "invited"), removed = all.filter(w => w.status === "removed");
  const li = S.ui.lastInvite;
  const mail = li ? `mailto:${encodeURIComponent(li.email)}?subject=${encodeURIComponent("Dein Teilnehmerplatz in der Playback Masterclass")}&body=${encodeURIComponent((firstName(li.name) ? "Hey " + firstName(li.name) : "Hey") + ",\n\ndein Teilnehmerplatz in der Playback Masterclass ist bestätigt! Registriere dich hier mit dieser E-Mail-Adresse:\n" + location.origin + "\n\nBis bald!")}` : "";
  const del = w => confirmBtn("wldel:" + w.id, "Löschen", `data-a="wlDelete" data-id="${w.id}"`);
  const pos = new Map(waiting.map((w, i) => [w.id, i]));
  const rows = [...waiting, ...invited, ...removed].map(w => ({ w, p: wlPhase(w) }));
  const editForm = w => `<form data-f="wlEdit" data-id="${w.id}" novalidate class="wl-edit">
      <div class="form-grid"><div class="field"><label class="label" for="we-n-${w.id}">Name (optional)</label><input id="we-n-${w.id}" name="name" type="text" value="${esc(w.full_name)}"></div>
      <div class="field"><label class="label" for="we-e-${w.id}">E-Mail</label><input id="we-e-${w.id}" name="email" type="email" value="${esc(w.email)}"></div></div>
      ${"reach" in w ? `<div class="field"><label class="label" for="we-r-${w.id}">Instagram oder WhatsApp</label><input id="we-r-${w.id}" name="reach" type="text" maxlength="80" value="${esc(w.reach)}"></div>` : ""}
      <div class="field"><label class="label" for="we-t-${w.id}">Nachricht</label><textarea id="we-t-${w.id}" name="note">${esc(w.note)}</textarea></div>
      ${"contact_note" in w ? `<div class="field"><label class="label" for="we-c-${w.id}">Notizen (nur für dich)</label><textarea id="we-c-${w.id}" name="cnote">${esc(w.contact_note)}</textarea></div>` : ""}
      <label class="inline-check" for="we-b-${w.id}"><input class="check" id="we-b-${w.id}" name="eb" type="checkbox" ${w.early_bird ? "checked" : ""} style="margin:0">Early-Bird</label>
      <div class="actions"><button class="btn primary small" type="submit">Speichern</button><button class="btn quiet small" type="button" data-a="wlEditOpen" data-id="">Abbrechen</button></div></form>`;

  const detail = (w, p) => {
    const contact = `<div class="wl-contact"><a href="mailto:${esc(w.email)}">${esc(w.email)}</a>${w.reach ? `<span class="reach-tag">${reachLink(w.reach)}</span>` : ""}</div>`;
    const notes = `${w.note ? `<p class="wl-note"><span class="muted">Nachricht:</span> ${esc(w.note)}</p>` : ""}${w.contact_note ? `<p class="wl-note"><span class="muted">Notizen:</span> ${esc(w.contact_note)}</p>` : ""}`;
    const inviteBtn = S.ui.confirm === "inv:" + w.id
      ? (() => { const e = ebDefault(w); return `<span class="actions" style="align-items:center"><span style="font-size:14px">Hat ${esc(wlName(w))} zugesagt?</span>${CONFIG.earlyBirdPriceHeadline ? `<label class="inline-check" for="inv-eb-${w.id}" style="font-size:14px"><input class="check" id="inv-eb-${w.id}" type="checkbox" ${e.want ? "checked" : ""} ${!e.want && !e.free ? "disabled" : ""} style="margin:0">Early-Bird${ebText() ? ` (${esc(ebText())})` : ""}${e.fromOffer ? " · wie im Angebot" : ""}${!e.free && !w.early_bird ? " · alle vergeben" : ""}</label>` : ""}<button class="btn primary small" type="button" data-a="wlInvite" data-id="${w.id}">Ja, Platz zusagen</button><button class="btn quiet small" type="button" data-a="confirm" data-k="">Abbrechen</button></span>`; })()
      : p.key === "einzel" ? "" : `<button class="btn ${p.key === "angebot" && /angenommen/.test(p.label) ? "primary " : ""}small" type="button" data-a="confirm" data-k="inv:${w.id}">Platz zusagen</button>`;
    const acts = w.status === "waiting"
      ? `${inviteBtn}${w.contact_stage === "gefuehrt" && !offerOf(w) ? `<button class="btn quiet small" type="button" data-a="wlStage" data-id="${w.id}" data-v="abgesagt">Abgesagt</button>` : ""}${!w.confirmed_at && S.D.mailReady ? `<button class="btn small quiet" type="button" data-a="wlResendOne" data-id="${w.id}">Bestätigung erneut senden</button>` : ""}`
      : w.status === "removed" ? `<button class="btn small" type="button" data-a="wlRestore" data-id="${w.id}">Wieder aufnehmen</button>`
      : (S.D.profiles.some(x => x.email.toLowerCase() === w.email) ? "" : S.D.mailReady ? `<button class="btn small" type="button" data-a="wlInviteMail" data-id="${w.id}">Einladung erneut senden</button>` : "");
    return `<div class="wl-detail">
      <div class="wl-col"><h3>Verlauf</h3>${wlTimeline(w)}</div>
      <div class="wl-col">${S.ui.wlEdit === w.id ? editForm(w) : `${contact}${notes}${stageControls(w)}${offerBox(w)}
        <div class="actions wl-acts">${acts}<button class="btn small quiet" type="button" data-a="wlEditOpen" data-id="${w.id}">Eintrag bearbeiten</button>${confirmBtn("wldel:" + w.id, "Eintrag löschen", `data-a="wlDelete" data-id="${w.id}"`)}</div>`}</div></div>`;
  };

  const row = ({ w, p }) => {
    const open = S.ui.wlOpen === w.id || S.ui.wlEdit === w.id;
    const nr = pos.has(w.id) ? `#${pos.get(w.id) + 1}` : "";
    return `<article class="wl-row${open ? " open" : ""}${p.urgent ? " urgent" : ""}">
      <div class="wl-head" data-a="wlOpen" data-id="${w.id}" role="button" tabindex="0" aria-expanded="${open}">
        <span class="wl-nr mono">${nr}</span>
        <span class="wl-who"><b>${esc(wlName(w))}</b>${w.full_name ? `<small>${esc(w.email)}</small>` : ""}${w.reach ? `<small class="wl-reach">${reachLink(w.reach)}</small>` : ""}</span>
        <span class="wl-phase"><span class="${p.cls}">${esc(p.label)}</span>${p.since && p.key !== "termin" ? `<small>${sinceText(p.since)}</small>` : ""}</span>
        <span class="wl-next">${p.next ? `${p.urgent ? `<b>${esc(p.next)}</b>` : esc(p.next)}` : ""}${w.early_bird ? ` <span class="eb-tag">Early-Bird</span>` : ""}</span>
        <span class="wl-chev" aria-hidden="true">›</span>
      </div>${open ? detail(w, p) : ""}</article>`;
  };

  const ORDER = [["alle", "Alle"], ["neu", "Neu"], ["angefragt", "Angefragt"], ["termin", "Termin"], ["gefuehrt", "Geführt"], ["angebot", "Angebot"], ["platz", "Zugesagt"], ["einzel", "Einzelstunde"], ["inaktiv", "Keine Antwort / Abgesagt"], ["entfernt", "Entfernt"]];
  const count = k => k === "alle" ? waiting.length : rows.filter(r => r.p.key === k).length;
  const cur = S.ui.wlFilter && ORDER.some(o => o[0] === S.ui.wlFilter) ? S.ui.wlFilter : "alle";
  const pipe = `<div class="wl-pipe" role="tablist" aria-label="Warteliste filtern">${ORDER.filter(([k]) => k === "alle" || count(k) || k === cur || ["neu", "angefragt", "termin", "gefuehrt", "angebot", "platz"].includes(k)).map(([k, t]) => `<button type="button" data-a="wlFilter" data-v="${k}" aria-selected="${cur === k}"><b>${count(k)}</b><span>${t}</span></button>`).join("")}</div>`;
  const list = cur === "alle" ? rows.filter(r => r.w.status === "waiting") : rows.filter(r => r.p.key === cur);
  if (cur === "termin") list.sort((a, b) => String(a.w.call_at).localeCompare(String(b.w.call_at)));

  const todo = rows.filter(r => r.p.urgent && r.w.status === "waiting");
  const todoCard = todo.length ? `<div class="card wl-todo"><h2>Braucht dich <span class="count">${todo.length}</span></h2>${todo.map(({ w, p }) => `<button type="button" class="wl-todo-row" data-a="wlOpen" data-id="${w.id}" data-scroll="1"><b>${esc(wlName(w))}</b><span>${esc(p.next)}</span><span class="${p.cls}">${esc(p.label)}</span></button>`).join("")}</div>` : "";

  return `<div class="card"><div class="book-head"><h2>Warteliste</h2><span class="muted">${waiting.length} wartend · ${invited.length} mit Platz · ${CONFIG.waitlistSpots} Teilnehmerplätze${CONFIG.earlyBirdPriceHeadline ? ` · Early-Bird ${all.filter(w => w.early_bird).length} von ${S.D.ebSlots || 3} vergeben` : ""}</span></div>
      ${pipe}
      ${li ? `<div class="notice">${esc(li.name)} hat jetzt einen Teilnehmerplatz.${li.early ? ` <b>Early-Bird:</b> ${esc(ebText())}${CONFIG.earlyBirdExtraSessions ? ` (${CONFIG.earlyBirdExtraSessions} zusätzliche 1:1-Session${CONFIG.earlyBirdExtraSessions > 1 ? "s sind" : " ist"} schon im Paket)` : ""}.` : ""} ${li.mailed ? "Die Einladungs-Mail ist raus." : `Schick jetzt noch die Einladung: <a href="${mail}">Einladungs-Mail schreiben</a>`}</div>` : ""}
    </div>
    ${todoCard}
    <div class="wl-list">${list.length ? list.map(row).join("") : `<p class="empty">${cur === "alle" ? "Gerade wartet niemand. Neue Einträge von der Startseite erscheinen hier." : "Hier ist gerade niemand."}</p>`}</div>
    <details class="card wl-more"${S.ui.wlAdd || S.ui.wlMail ? " open" : ""}><summary>Person hinzufügen, Rundmail, Mail-Protokoll, Einstellungen</summary>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:14px"><label for="wlPack" class="muted">1:1s im Paket für neue Einladungen</label><input id="wlPack" type="number" min="0" max="100" value="${S.ui.wlPack == null ? 4 : S.ui.wlPack}" data-wlpack style="width:80px;font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line-2);border-radius:var(--r);padding:6px 8px"></div>
      <div><button class="btn small" type="button" data-a="wlAddOpen">${S.ui.wlAdd ? "Formular schließen" : "Person hinzufügen"}</button></div>
      ${S.ui.wlAdd ? `<form data-f="wlAdd" novalidate style="display:flex;flex-direction:column;gap:10px">
        <div class="form-grid"><div class="field"><label class="label" for="wa-n">Name (optional)</label><input id="wa-n" name="name" type="text"></div>
        <div class="field"><label class="label" for="wa-e">E-Mail</label><input id="wa-e" name="email" type="email"></div></div>
        <div class="field"><label class="label" for="wa-t">Nachricht (optional)</label><textarea id="wa-t" name="note"></textarea></div>
        <p class="muted" style="font-size:13px">Die Person kommt ans Ende der Warteliste. Trag nur Leute ein, die zugestimmt haben, auf die Liste zu kommen.</p>
        <div class="actions"><button class="btn primary small" type="submit">Hinzufügen</button></div></form>` : ""}
      ${wlMailCard(waiting)}
    </details>`;
}

const MAIL_KIND = { geschenk: "Geschenk", bestaetigung: "Bestätigung", coach_info: "Info an dich", einladung: "Einladung", rundmail: "Rundmail" };
function wlMailCard(waiting) {
  const ready = S.D.mailReady, unconf = waiting.filter(w => !w.confirmed_at).length, conf = waiting.length - unconf;
  const d = S.ui.wlMailDraft || { subject: "", body: "", only: true }, chk = S.ui.wlMailCheck;
  const log = S.D.mailLog || [];
  const st = m => m.status === "kein_schluessel" ? `<span class="muted-tag">nicht verschickt</span>` : m.status_code == null ? (m.error ? `<span class="err-tag" title="${esc(m.error)}">Fehler</span>` : `<span class="muted-tag">übergeben</span>`) : m.status_code < 300 ? `<span class="ok-tag">verschickt</span>` : `<span class="err-tag" title="${esc(m.error || "")}">Fehler ${m.status_code}</span>`;
  const form = chk ? `<div class="mail-check"><p>Diese Nachricht geht an <b>${chk.n} ${chk.n === 1 ? "Person" : "Personen"}</b>${chk.only ? " (nur bestätigte Einträge)" : ""}:</p>
        <p><b>${esc(chk.subject)}</b></p><p class="muted" style="white-space:pre-line">${esc(chk.body)}</p>
        <div class="actions"><button class="btn primary small" type="button" data-a="wlMailSend">Jetzt senden</button><button class="btn quiet small" type="button" data-a="wlMailBack">Zurück</button></div></div>`
    : `<form data-f="wlMail" novalidate style="display:flex;flex-direction:column;gap:10px">
        <div class="field"><label class="label" for="wm-s">Betreff</label><input id="wm-s" name="subject" type="text" maxlength="150" value="${esc(d.subject)}" placeholder="z. B. Neuigkeiten zum Start im Januar"></div>
        <div class="field"><label class="label" for="wm-b">Text</label><textarea id="wm-b" name="body" rows="7" placeholder="Hey {vorname}, …">${esc(d.body)}</textarea></div>
        <p class="muted" style="font-size:13px">Platzhalter: <code>{vorname}</code> und <code>{nr}</code> (echte Nummer auf der Warteliste, unter Platz 10 lieber weglassen). Unter jeder Mail stehen automatisch der Stand (ab Platz 10 mit Nummer) und ein Abmelde-Link.</p>
        <label class="inline-check" for="wm-o"><input class="check" id="wm-o" name="only" type="checkbox" ${d.only ? "checked" : ""} style="margin:0">Nur an bestätigte Einträge (${conf})</label>
        <div class="actions"><button class="btn primary small" type="submit">Weiter</button></div></form>`;
  return `<div class="wl-mails"><div class="book-head"><h2>Mails</h2>${ready === true ? `<span class="ok-tag">Mailversand aktiv</span>` : ""}</div>
    ${ready === false ? `<div class="notice">Der Mailversand ist noch nicht eingerichtet: In Supabase fehlt der Resend-Schlüssel. Bis dahin werden Mails nur protokolliert, nicht verschickt.</div>` : ready == null ? `<div class="notice">Mail-Funktionen sind noch nicht in der Datenbank. Sie kommen mit dem nächsten Update.</div>` : ""}
    <p class="muted" style="font-size:14px">Neue Einträge bekommen automatisch eine Mail zum Bestätigen mit ihrer Nummer, und du bekommst eine Info. Beim Klick auf „Platz zusagen“ geht die Mail mit „Konto erstellen“ automatisch raus.</p>
    ${ready ? `<div class="actions" style="align-items:center">${unconf ? `<button class="btn small" type="button" data-a="wlResend">Bestätigung erneut senden (${unconf} offen)</button>` : `<span class="muted" style="font-size:13px">Alle Wartenden haben bestätigt.</span>`}
      <button class="btn small" type="button" data-a="wlMailOpen">${S.ui.wlMail ? "Nachricht schließen" : "Nachricht an die Warteliste"}</button></div>
      ${S.ui.wlMail ? form : ""}` : ""}
    ${log.length ? `<details class="tbl"><summary>Letzte Mails</summary><div class="table-wrap"><table><thead><tr><th>Wann</th><th>Art</th><th>An</th><th>Status</th></tr></thead><tbody>${log.map(m => `<tr><td>${fmt(m.created_at)}</td><td>${esc(MAIL_KIND[m.kind] || m.kind)}</td><td>${esc(m.to_email)}</td><td>${st(m)}</td></tr>`).join("")}</tbody></table></div></details>` : ""}
  </div>`;
}

function adminUsers() {
  if (S.ui.user) return adminUserDetail();
  const st = students();
  return `<div class="admin-head"><h2>Schüler</h2><button class="btn primary" type="button" data-a="toggleInvite">Schüler einladen</button></div>
    <form class="card" data-f="invite" ${S.ui.inviteOpen ? "" : "hidden"} novalidate>
      <h2>Schüler einladen</h2>
      <p class="muted" style="font-size:14px">Trag die E-Mail-Adresse ein. Die Person bekommt automatisch eine Mail mit dem Link zum Konto-Erstellen. Wer sich mit genau dieser Adresse registriert, bekommt Paket und Kurszugang.</p>
      <div class="form-grid">
        <div class="field"><label class="label" for="iName">Name</label><input id="iName" name="name" type="text"></div>
        <div class="field"><label class="label" for="iEmail">E-Mail</label><input id="iEmail" name="email" type="email" required></div>
        <div class="field"><label class="label" for="iPack">1:1s im Paket</label><input id="iPack" name="pack" type="number" min="0" max="100" value="4"></div>
        <div class="field"><span class="label">Videokurs</span><label class="inline-check" for="iCourse"><input class="check" id="iCourse" name="course" type="checkbox" checked style="margin:0">Zugang freischalten</label></div>
      </div>
      ${preLaunch() ? `<label class="inline-check" for="iEarly"><input class="check" id="iEarly" name="early" type="checkbox" style="margin:0">Kurs schon vor dem Kursstart zeigen (statt Countdown)</label>` : ""}
      <p class="muted" style="font-size:13px">Schüler, die du hier einlädst, zählen nicht zu den ${CONFIG.waitlistSpots} Teilnehmerplätzen der Warteliste und erscheinen nicht auf der Startseite.</p>
      <div class="actions"><button class="btn primary" type="submit">Einladen</button><button class="btn quiet" type="button" data-a="toggleInvite">Abbrechen</button></div>
    </form>
    ${S.D.invites.length ? `<div class="card"><h2>Offene Einladungen</h2><p class="muted" style="font-size:14px">Diese Personen haben sich noch nicht registriert.</p>${S.D.invites.map(i => `<div class="todo"><div class="what"><span><b>${esc(i.full_name || i.email)}</b> · ${esc(i.email)} · ${i.package_total} 1:1s${i.course_access ? " · mit Kurs" : ""}${i.early_access ? " · Kurs schon vor dem Start" : ""}</span></div><span class="actions">${S.D.mailReady ? `<button class="btn small" type="button" data-a="inviteResend" data-id="${esc(i.email)}">Mail erneut senden</button>` : ""}${confirmBtn("inv:" + i.email, "Zurückziehen", `data-a="delInvite" data-id="${esc(i.email)}"`)}</span></div>`).join("")}</div>` : ""}
    <div class="table-wrap"><table class="utable"><thead><tr><th>Schüler</th><th>1:1s</th><th>Videokurs</th><th>Zugang</th><th>Nächster Termin</th></tr></thead><tbody>
      ${st.length ? st.map(p => { const l = leftFor(p), pc = pctFor(p), nb = upcomingOf(p.id)[0];
        const pa = paceOf(p), exp = accessExpired(p);
        return `<tr data-a="openUser" data-id="${p.id}" tabindex="0"><td><b>${esc(p.full_name || "–")}</b><span class="sub">${esc(p.email)}${p.invited ? "" : " · nicht eingeladen"}</span><span class="sub">dabei seit ${fmtY(p.started_at)}${pa.pre ? "" : pa.done ? " · Coaching-Zeit vorbei" : ` · Woche ${pa.week} von ${pa.weeks}`}</span></td>
          <td data-l="1:1s"><span class="pill ${l <= 0 ? "zero" : ""}">${Math.max(0, l)} offen</span><span class="sub">${sessionsOf(p.id).length} von ${p.package_total} genutzt</span>${pa.pre ? "" : pa.sTag ? `<span class="sub">${pa.sTag}</span>` : ""}</td>
          <td data-l="Videokurs">${p.course_access ? `<div class="pct-cell"><div class="track"><i style="width:${pc}%"></i></div><span class="mono" style="font-size:12.5px">${pc}%</span></div>${pa.pre ? "" : pa.cTag ? `<span class="sub">${pa.cTag}</span>` : ""}` : `<span class="muted">Kein Zugang</span>`}</td>
          <td data-l="Zugang">${p.course_access ? `${exp ? `<span class="err-tag">abgelaufen</span>` : `bis ${fmtY(accessUntil(p))}`}<span class="sub">${exp ? fmtY(accessUntil(p)) : monthsLeftText(p)}</span>` : `<span class="muted">–</span>`}</td>
          <td data-l="Nächster Termin">${nb ? (() => { const t = fmtTs(nb.starts_at); return `${fmt(t.date)}, ${t.time} Uhr`; })() : `<span class="muted">Kein Termin</span>`}</td></tr>`; }).join("")
        : `<tr><td colspan="5" class="muted">Noch keine Schüler. Lade den ersten über „Schüler einladen“ ein.</td></tr>`}
    </tbody></table></div>`;
}

function confirmBtn(key, label, attrs) {
  return S.ui.confirm === key
    ? `<span class="actions" style="align-items:center"><span style="font-size:14px">Sicher?</span><button class="btn small" type="button" ${attrs}>Ja, ${esc(label.toLowerCase())}</button><button class="btn small quiet" type="button" data-a="confirm" data-k="">Abbrechen</button></span>`
    : `<button class="btn small quiet" type="button" data-a="confirm" data-k="${esc(key)}">${esc(label)}</button>`;
}

function adminUserDetail() {
  const p = S.D.profiles.find(x => x.id === S.ui.user);
  if (!p) { S.ui.user = null; return adminUsers(); }
  const ss = sessionsOf(p.id), up = upcomingOf(p.id), dn = progressOf(p.id);
  const mods = modsSorted();
  return `<button class="btn quiet small back" type="button" data-a="openUser" data-id="">← Alle Schüler</button>
    <div class="intro user-intro"><div><h1>${esc(p.full_name || p.email)}</h1><p class="muted">${esc(p.email)} · dabei seit ${fmtY(p.started_at)}</p></div>${p.invited ? `<button class="btn small" type="button" data-a="viewAs" data-id="${p.id}">Als ${esc(firstName(p.full_name) || "Schüler")} ansehen</button>` : ""}</div>
    ${(() => { const pa = paceOf(p), exp = accessExpired(p), cm = CONFIG.coachingMonths || 4;
      return `<div class="card"><span class="label">Laufzeit und Zeitplan</span>
        <div class="facts"><span><b>${pa.pre ? "–" : pa.done ? "vorbei" : pa.week + "/" + pa.weeks}</b>${pa.pre ? pa.text : `Woche der ${cm} Monate`}</span><span><b>${pa.pre ? "–" : pa.used + pa.booked + " / " + pa.expS}</b>1:1s genutzt+gebucht / Plan</span><span><b>${pa.pre ? "–" : pa.pc + " / " + pa.expPct + " %"}</b>Kurs / Plan</span><span><b style="${exp ? "color:var(--danger)" : ""}">${exp ? "abgelaufen" : monthsLeftText(p).replace(/^noch /, "")}</b>Zugang ${exp ? "seit" : "bis"} ${fmtY(accessUntil(p))}</span></div>
        ${pa.pre ? "" : `<div class="pace-tags">${pa.sTag ? `<span>1:1s ${pa.sTag}</span>` : ""}${pa.cTag ? `<span>Kurs ${pa.cTag}</span>` : ""}</div>`}
        <div class="pace-edit"><label class="muted" for="pStart">Dabei seit</label><input id="pStart" type="date" data-started="${p.id}" value="${esc(p.started_at)}">
          ${"access_until" in p ? `<label class="muted" for="pUntil">Zugang bis</label><input id="pUntil" type="date" data-until="${p.id}" value="${esc(p.access_until || "")}" placeholder="${esc(accessUntil(p))}"><span class="muted" style="font-size:13px">${p.access_until ? "eigenes Datum" : `Standard: ${CONFIG.accessMonths || 12} Monate ab ${fmtY(effStart(p))}`}</span>` : ""}</div>
      </div>`; })()}
    ${!p.invited ? `<div class="notice">Diese Person hat sich ohne Einladung registriert und hat deshalb keinen Zugang. <button class="btn small" type="button" data-a="grant" data-id="${p.id}" style="margin-left:8px">Als Schüler aufnehmen</button></div>` : ""}
    <div class="two">
      <div class="card"><span class="label">1:1-Paket</span>
        <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap"><div class="stepper"><button type="button" data-a="pack" data-d="-1" aria-label="Eine Session weniger">−</button><output>${p.package_total}</output><button type="button" data-a="pack" data-d="1" aria-label="Eine Session mehr">+</button></div><span class="muted" style="font-size:14px">Sessions im Paket</span></div>
        <div class="facts"><span><b>${ss.length}</b>genutzt</span><span><b>${up.length}</b>gebucht</span><span><b style="color:var(--accent-hi)">${Math.max(0, leftFor(p))}</b>offen</span></div>
      </div>
      <div class="card"><span class="label">Videokurs</span>
        <label class="inline-check" for="courseAcc"><input class="check" id="courseAcc" type="checkbox" data-access="${p.id}" ${p.course_access ? "checked" : ""} style="margin:0">Zugang freigeschaltet</label>
        ${preLaunch() && "early_access" in p ? `<label class="inline-check" for="earlyAcc"><input class="check" id="earlyAcc" type="checkbox" data-early="${p.id}" ${p.early_access ? "checked" : ""} style="margin:0">Kurs schon vor dem Kursstart zeigen (sonst Countdown-Seite)</label>` : ""}
        ${p.course_access ? progressHTML(p) + `<div style="display:flex;flex-direction:column;gap:8px">${mods.map((m, mi) => { const ls = lessonsOf(m), d = ls.filter(l => dn.has(l.id)).length; return `<div class="mod-line"><span>${mi + 1}. ${esc(m.title)}</span><div class="track"><i style="width:${ls.length ? d / ls.length * 100 : 0}%"></i></div><span class="mono muted" style="font-size:12px;text-align:right">${d}/${ls.length}</span></div>`; }).join("")}</div>` : `<p class="muted">Kein Zugang zum Videokurs.</p>`}
      </div>
    </div>
    ${p.course_access && mods.length ? `<div class="card"><span class="label">Freischaltung der Module</span><div>${mods.map((m, mi) => { const a = access(p, m);
      return `<div class="unlock-row"><div><b>${mi + 1}. ${esc(m.title)}</b><div class="st ${a.ok ? "ok" : ""}">${a.ok ? "Frei" : LOCK + " Gesperrt"} · ${esc(a.why)}</div></div>
        ${a.manual ? `<button class="btn small quiet" type="button" data-a="relock" data-id="${m.id}">Wieder nach Regel</button>` : a.ok ? "" : `<button class="btn small" type="button" data-a="unlock" data-id="${m.id}">Jetzt freischalten</button>`}</div>`; }).join("")}</div></div>` : ""}
    <form class="card" data-f="session" novalidate>
      <h2>Session eintragen</h2>
      <p class="muted" style="font-size:14px">Nach einem 1:1: Notiz und Aufgaben eintragen. Der Schüler sieht beides sofort unter 1:1s. Die Session zählt als genutzt.</p>
      <div class="form-grid">
        <div class="field"><label class="label" for="nDate">Datum</label><input id="nDate" name="date" type="date" value="${today()}"></div>
        <div class="field"><label class="label" for="nTopic">Thema</label><input id="nTopic" name="topic" type="text" placeholder="z. B. Setlist in AbleSet"></div>
      </div>
      <div class="field"><label class="label" for="nNotes">Notiz</label><textarea id="nNotes" name="notes" placeholder="Was habt ihr gemacht, was läuft gut, was noch nicht?"></textarea></div>
      <div class="field"><label class="label" for="nHw">Aufgaben bis zum nächsten Mal (eine pro Zeile)</label><textarea id="nHw" name="tasks"></textarea></div>
      <div class="actions"><button class="btn primary" type="submit">Session speichern</button></div>
    </form>
    <form class="card" data-f="booking" novalidate>
      <h2>Termin eintragen</h2>
      <p class="muted" style="font-size:14px">Für Termine, die ihr direkt ausgemacht habt. Der Schüler sieht den Termin unter 1:1s. Nach dem Termin trägst du oben die Session ein und löschst den Termin.</p>
      <div class="form-grid">
        <div class="field"><label class="label" for="bDate">Datum</label><input id="bDate" name="date" type="date" value="${today()}"></div>
        <div class="field"><label class="label" for="bTime">Uhrzeit</label><input id="bTime" name="time" type="time" value="18:00"></div>
      </div>
      <div class="field"><label class="label" for="bTopic">Thema (optional)</label><input id="bTopic" name="topic" type="text"></div>
      <div class="actions"><button class="btn primary" type="submit">Termin eintragen</button></div>
    </form>
    <span class="label group-label">Sessions</span>
    ${up.map(b => { const t = fmtTs(b.starts_at); return `<article class="card session"><div class="session-meta"><b class="mono">${fmt(t.date)}</b><span class="muted" style="font-size:13px">${t.wd}, ${t.time} Uhr</span><span class="label" style="color:var(--accent-hi)">Gebucht</span><span style="margin-left:auto">${confirmBtn("book:" + b.id, "Termin löschen", `data-a="delBooking" data-id="${b.id}"`)}</span></div><h3>${esc(b.topic || "1:1")}</h3></article>`; }).join("")}
    ${ss.length ? ss.map(s => `<article class="card session"><div class="session-meta"><b class="mono">${fmtY(s.held_on)}</b><span style="margin-left:auto">${confirmBtn("ses:" + s.id, "Löschen", `data-a="delSession" data-id="${s.id}"`)}</span></div><h3>${esc(s.topic)}</h3>${s.notes ? `<p class="note" style="white-space:pre-line">${esc(s.notes)}</p>` : ""}${s.session_tasks.length ? `<ul class="points">${s.session_tasks.map(t => `<li>${t.done ? "✓ " : ""}${esc(t.body)}</li>`).join("")}</ul>` : ""}</article>`).join("") : `<p class="empty">Noch keine Sessions.</p>`}
    <form class="card" data-f="editUser" novalidate><h2>Name ändern</h2>
      <div class="field"><label class="label" for="euName">Name</label><input id="euName" name="name" type="text" value="${esc(p.full_name)}"></div>
      <div class="actions"><button class="btn" type="submit">Speichern</button></div></form>
    <div class="card"><h2>Schüler entfernen</h2>
      <p class="muted" style="font-size:14px">Entfernt Profil, Sessions, Notizen, Fragen und Fortschritt endgültig. Das Login-Konto löschst du danach in Supabase unter Authentication → Users.</p>
      <div>${S.ui.confirm === "user:" + p.id ? `<span class="actions" style="align-items:center"><span style="font-size:14px">${esc(p.full_name || p.email)} wirklich entfernen?</span><button class="btn danger-btn" type="button" data-a="delUser" data-id="${p.id}">Endgültig entfernen</button><button class="btn quiet" type="button" data-a="confirm" data-k="">Abbrechen</button></span>` : `<button class="btn danger-btn" type="button" data-a="confirm" data-k="user:${p.id}">Schüler entfernen</button>`}</div>
    </div>`;
}

function adminKurs() {
  const mods = modsSorted(), ed = S.ui.editLesson;
  let editor = "";
  if (ed) {
    const l = ed.id ? getLesson(ed.id) : null, files = l ? S.D.files.filter(f => f.lesson_id === l.id) : [];
    editor = `<form class="card" data-f="lesson" novalidate>
      <h2>${l ? "Lektion bearbeiten" : "Neue Lektion"}</h2>
      <div class="form-grid">
        <div class="field"><label class="label" for="leMod">Modul</label><select id="leMod" name="module">${mods.map((m, i) => `<option value="${m.id}" ${m.id === ed.module ? "selected" : ""}>${i + 1}. ${esc(m.title)}</option>`).join("")}</select></div>
        <div class="field"><label class="label" for="leDur">Dauer (Minuten:Sekunden)</label><input id="leDur" name="dur" type="text" placeholder="10:30" value="${l ? mmss(l.duration_seconds) : ""}"></div>
      </div>
      <div class="field"><label class="label" for="leName">Titel</label><input id="leName" name="title" type="text" value="${l ? esc(l.title) : ""}"></div>
      <div class="field"><label class="label" for="leVideo">Video-ID bei Bunny Stream (optional)</label><input id="leVideo" name="video" type="text" value="${l ? esc(l.video_id || "") : ""}" placeholder="Kommt mit der Video-Anbindung"></div>
      <div class="field"><label class="label" for="lePts">Inhalte (einer pro Zeile)</label><textarea id="lePts" name="points">${l ? esc(l.points.join("\n")) : ""}</textarea></div>
      <div class="actions"><button class="btn primary" type="submit">Speichern</button><button class="btn quiet" type="button" data-a="editLesson" data-id="">Schließen</button></div>
      ${l ? `<div class="files"><span class="label">Material zum Download</span>
        ${files.map(f => `<div class="file-row"><span>${esc(f.file_name)}</span>${confirmBtn("file:" + f.id, "Entfernen", `data-a="delFile" data-id="${f.id}"`)}</div>`).join("") || `<p class="empty">Noch kein Material.</p>`}
        <label class="btn small" style="align-self:flex-start">Datei hochladen<input type="file" data-upload="${l.id}" hidden></label></div>` : `<p class="empty">Material kannst du hochladen, sobald die Lektion gespeichert ist.</p>`}
    </form>`;
  }
  const dripSel = m => `<span class="drip-inline">Freischaltung:
      <select data-drip="${m.id}" aria-label="Freischaltung für ${esc(m.title)}">${[["now", "Sofort"], ["days", "Nach Tagen ab Start"], ["sessions", "Nach Anzahl 1:1s"], ["manual", "Manuell durch mich"]].map(([v, t]) => `<option value="${v}" ${m.drip_type === v ? "selected" : ""}>${t}</option>`).join("")}</select>
      ${m.drip_type === "days" || m.drip_type === "sessions" ? `<input type="number" min="1" max="365" value="${m.drip_value || 1}" data-dripn="${m.id}" aria-label="${m.drip_type === "days" ? "Tage" : "Anzahl 1:1s"}"> ${m.drip_type === "days" ? "Tage" : "1:1s"}` : ""}</span>`;
  return `${editor}
    <div class="card">
      <div class="book-head"><h2>Inhalte</h2><button class="btn small" type="button" data-a="addModule">Modul hinzufügen</button></div>
      <p class="muted" style="font-size:14px">Bei jedem Modul legst du fest, wann es freigeschaltet wird. Tage zählen ab dem Start des Schülers, 1:1s ab dem Eintragen der Session.</p>
      <div>${mods.length ? mods.map((m, mi) => `<div class="mod-admin">
        <div class="mod-admin-head"><span class="label" style="min-width:64px">Modul ${mi + 1}</span><input data-mt="${m.id}" value="${esc(m.title)}" aria-label="Titel von Modul ${mi + 1}"><button class="btn small" type="button" data-a="newLesson" data-id="${m.id}">Lektion hinzufügen</button>${confirmBtn("mod:" + m.id, "Löschen", `data-a="delModule" data-id="${m.id}"`)}</div>
        ${dripSel(m)}
        ${lessonsOf(m).length ? lessonsOf(m).map((l, li) => { const fc = S.D.files.filter(f => f.lesson_id === l.id).length; return `<div class="les-row"><span class="num">${li + 1}</span><span>${esc(l.title)}</span><span class="info">${mmss(l.duration_seconds)} min${fc ? ` · ${fc} Datei${fc > 1 ? "en" : ""}` : ""}${l.video_id ? " · Video" : ""}</span>
          <div class="actions"><button class="btn small" type="button" data-a="editLesson" data-id="${l.id}">Bearbeiten</button>${confirmBtn("les:" + l.id, "Löschen", `data-a="delLesson" data-id="${l.id}"`)}</div></div>`; }).join("") : `<p class="empty">Noch keine Lektionen.</p>`}
      </div>`).join("") : `<p class="empty">Noch keine Module. Leg mit „Modul hinzufügen“ los.</p>`}</div>
    </div>`;
}

function adminFragen() {
  const qs = [...S.D.questions].sort((a, b) => (!!a.answer - !!b.answer) || b.created_at.localeCompare(a.created_at));
  return qs.length ? qs.map(q => `<article class="card" style="gap:10px"><div class="session-meta"><b>${esc(profileName(q.user_id))}</b><span class="muted" style="font-size:13px">${fmt(q.created_at)} · ${q.lesson_id && getLesson(q.lesson_id) ? "Lektion „" + esc(getLesson(q.lesson_id).title) + "“" : "Allgemeine Frage"}</span>${q.answer ? '<span class="label" style="color:var(--ok)">Beantwortet</span>' : '<span class="label" style="color:var(--accent-hi)">Offen</span>'}</div>
    <p style="white-space:pre-line">${esc(q.body)}</p>
    ${q.answer ? `<p class="note" style="white-space:pre-line">${esc(q.answer)}</p>` : `<form data-f="answer" data-id="${q.id}" novalidate style="display:flex;flex-direction:column;gap:10px"><div class="field"><label class="label" for="ans-${q.id}">Deine Antwort</label><textarea id="ans-${q.id}" name="answer"></textarea></div><div class="actions"><button class="btn primary small" type="submit">Antwort senden</button></div></form>`}<div class="actions" style="align-items:center">${confirmBtn("q:" + q.id, "Frage löschen", `data-a="delQuestion" data-id="${q.id}"`)}</div></article>`).join("")
    : `<p class="empty">Noch keine Fragen.</p>`;
}

function adminSlots() {
  const now = Date.now(), list = (S.D.slots || []).filter(x => new Date(x.starts_at).getTime() > now - 3600e3);
  const days = new Map(); list.forEach(x => { const k = dayKey(x.starts_at); if (!days.has(k)) days.set(k, []); days.get(k).push(x); });
  const booked = list.filter(x => x.booking_id).length, reqs = list.filter(x => { const b = x.booking_id && S.D.bookings.find(y => y.id === x.booking_id); return b && b.status === "requested"; }).length;
  return `<form class="card" data-f="slotAdd" novalidate>
      <h2>Freie 1:1-Zeiten einstellen</h2>
      <p class="muted" style="font-size:14px">Schüler sehen nur Zeiten, die mehr als 48 Stunden entfernt sind, und fragen sie an. Du bestätigst oder lehnst ab, der Schüler bekommt jeweils eine Mail. Absagen können Schüler bis 24 Stunden vorher. Jede Anfrage zählt gegen ihr 1:1-Paket.</p>
      <div class="two-fields">
        <div class="field"><label class="label" for="slWhen">Beginn</label><input id="slWhen" name="when" type="datetime-local"></div>
        <div class="field"><label class="label" for="slMin">Dauer (Minuten)</label><input id="slMin" name="minutes" type="number" min="15" max="240" step="15" value="60"></div>
      </div>
      <div class="field"><label class="label" for="slRep">Wöchentlich wiederholen</label><select id="slRep" name="repeat">${[1, 2, 3, 4, 6, 8].map(n => `<option value="${n}">${n === 1 ? "Nur einmal" : n + " Wochen"}</option>`).join("")}</select></div>
      <div class="actions"><button class="btn primary" type="submit">Zeit einstellen</button></div>
    </form>
    <span class="label group-label">Kommende Zeiten · ${list.length - booked} frei, ${reqs} angefragt, ${booked - reqs} bestätigt</span>
    ${list.length ? `<div class="card slot-admin">${[...days.values()].map(ls => `<div class="slot-admin-day"><b>${dayLabel(ls[0].starts_at)}</b>${ls.map(x => {
      const b = x.booking_id && S.D.bookings.find(y => y.id === x.booking_id), t = fmtTs(x.starts_at);
      return `<div class="slot-admin-row"><span class="mono">${t.time}</span><span>${b ? `<b>${esc(profileName(b.user_id))}</b>${b.topic ? ` <span class="muted">· ${esc(b.topic)}</span>` : ""}` : `<span class="muted">frei · ${x.minutes} Min.</span>`}</span>
        ${b && b.status === "requested" ? `<span class="actions" style="align-items:center"><span class="muted-tag">Angefragt</span><button class="btn small primary" type="button" data-a="bookingDecide" data-id="${b.id}" data-v="1">Bestätigen</button>${confirmBtn("bd:" + b.id, "Ablehnen", `data-a="bookingDecide" data-id="${b.id}" data-v="0"`)}</span>`
          : b ? `<span class="actions" style="align-items:center"><span class="ok-tag">Bestätigt</span>${confirmBtn("sb:" + x.id, "Termin absagen", `data-a="slotCancelBooking" data-id="${x.id}"`)}</span>` : confirmBtn("sd:" + x.id, "Löschen", `data-a="slotDel" data-id="${x.id}"`)}</div>`;
    }).join("")}</div>`).join("")}</div>` : `<p class="empty">Noch keine Zeiten eingestellt.</p>`}`;
}

function adminDownloads() {
  const e = S.ui.editDl && S.D.downloads.find(d => d.id === S.ui.editDl);
  const cats = [...new Set(["Max for Live", "Templates", "Clips & Presets", "Anleitungen", ...S.D.downloads.map(d => d.category)])];
  const log = S.D.dlLog || [];
  return `<form class="card" data-f="dlSave" novalidate>
      <h2>${e ? "Download bearbeiten" : "Neuer Download"}</h2>
      <p class="muted" style="font-size:14px">Am besten eine ZIP-Datei pro Download (z. B. Device, Clips und Anleitung zusammen). Bis 200 MB. Sichtbar für alle Schüler mit Kurszugang.</p>
      <div class="field"><label class="label" for="dlTitle">Titel</label><input id="dlTitle" name="title" type="text" maxlength="120" value="${e ? esc(e.title) : ""}" placeholder="z. B. Saschpak's Sections Maker"></div>
      <div class="two-fields">
        <div class="field"><label class="label" for="dlCat">Kategorie</label><input id="dlCat" name="category" type="text" maxlength="60" list="dlCats" value="${esc(e ? e.category : "Max for Live")}"><datalist id="dlCats">${cats.map(c => `<option value="${esc(c)}">`).join("")}</datalist></div>
        <div class="field"><label class="label" for="dlVer">Version (optional)</label><input id="dlVer" name="version" type="text" maxlength="30" value="${e ? esc(e.version) : ""}" placeholder="z. B. 1.0"></div>
      </div>
      <div class="field"><label class="label" for="dlDesc">Beschreibung</label><textarea id="dlDesc" name="description" maxlength="1000" style="min-height:90px" placeholder="Was ist das, und wofür brauche ich es?">${e ? esc(e.description) : ""}</textarea></div>
      <div class="field"><label class="label" for="dlFile">${e ? `Datei ersetzen (optional, jetzt: ${esc(e.file_name)})` : "Datei"}</label><input id="dlFile" name="file" type="file"></div>
      <label class="inline-check"><input class="check" type="checkbox" name="published" ${!e || e.published ? "checked" : ""}><span>Für Schüler sichtbar</span></label>
      <div class="actions"><button class="btn primary" type="submit">${e ? "Änderungen speichern" : "Hochladen"}</button>${e ? `<button class="btn quiet" type="button" data-a="editDl" data-id="">Abbrechen</button>` : ""}</div>
    </form>
    ${S.D.downloads.length ? dlGroups(S.D.downloads).map(([cat, items]) => `<span class="label group-label">${esc(cat)}</span>${items.map(d => {
      const l = log.filter(x => x.download_id === d.id), who = new Set(l.map(x => x.user_id)).size;
      return `<div class="card dl-admin"><div class="dl-item">
        <span class="dl-ext">${esc(dlExt(d.file_name))}</span>
        <div class="dl-main"><b>${esc(d.title)}${d.published ? "" : ` <span class="muted-tag">Entwurf</span>`}</b>${d.description ? `<p>${esc(d.description)}</p>` : ""}
          <span class="dl-meta">${[esc(d.file_name), fmtSize(d.size_bytes), d.version ? "Version " + esc(d.version) : "", "Stand " + fmtY(d.updated_at)].filter(Boolean).join(" · ")}</span>
          <span class="dl-meta">${l.length ? `${l.length}× geladen von ${who} ${who === 1 ? "Person" : "Personen"}, zuletzt ${fmtY(l[l.length - 1].at)}` : "Noch nicht geladen"}</span></div></div>
        <div class="actions" style="align-items:center"><button class="btn small" type="button" data-a="editDl" data-id="${d.id}">Bearbeiten</button><button class="btn small quiet" type="button" data-a="dl" data-id="${d.id}">Testen</button>${confirmBtn("dl:" + d.id, "Löschen", `data-a="delDl" data-id="${d.id}"`)}</div></div>`;
    }).join("")}`).join("") : `<p class="empty">Noch keine Downloads.</p>`}`;
}

function adminNews() {
  const e = S.ui.editNews && S.D.news.find(n => n.id === S.ui.editNews);
  return `<form class="card" data-f="news" novalidate>
      <h2>${e ? "News bearbeiten" : "News schreiben"}</h2>
      <div class="field"><label class="label" for="nwTitle">Überschrift</label><input id="nwTitle" name="title" type="text" value="${e ? esc(e.title) : ""}"></div>
      <div class="field"><label class="label" for="nwText">Text</label><textarea id="nwText" name="body" style="min-height:120px">${e ? esc(e.body) : ""}</textarea></div>
      <div class="actions"><button class="btn primary" type="submit">${e ? "Änderungen speichern" : "Veröffentlichen"}</button>${e ? `<button class="btn quiet" type="button" data-a="editNews" data-id="">Abbrechen</button>` : ""}</div>
    </form>
    <span class="label group-label">Veröffentlicht</span>
    ${S.D.news.length ? S.D.news.map(n => `<article class="card news-admin"><span class="label">${fmtY(n.published_at)}</span><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p>
      <div class="actions" style="align-items:center"><button class="btn small" type="button" data-a="editNews" data-id="${n.id}">Bearbeiten</button>${confirmBtn("news:" + n.id, "Löschen", `data-a="delNews" data-id="${n.id}"`)}</div></article>`).join("") : `<p class="empty">Noch keine News veröffentlicht.</p>`}`;
}

/* ---------- Aktionen ---------- */
const A = {
  authView: el => { S.authView = el.dataset.v; render(); },
  goAuth: el => { S.showAuth = true; S.authView = el.dataset.v || "login"; history.replaceState(null, "", location.pathname + "#login"); render(); window.scrollTo(0, 0); },
  reloadPage: () => location.reload(),
  goLanding: async () => { S.showAuth = false; S.ui.unsub = null; history.replaceState(null, "", location.pathname); await loadLanding(); render(); window.scrollTo(0, 0); },
  playIntro: () => {
    const v = $(".hero-video"); if (!v) return;
    const p = v.play(); if (p && p.catch) p.catch(() => {});
    try {
      if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
      else if (v.requestFullscreen) v.requestFullscreen().catch(() => v.scrollIntoView({ behavior: "smooth", block: "center" }));
      else v.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (e) { v.scrollIntoView({ behavior: "smooth", block: "center" }); }
  },
  toKurs: () => { const el = $("#kurs") || $("#paket"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); },
  toPaket: () => { const el = $("#paket"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); },
  toWaitlist: () => { const el = $("#warteliste"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); const f = $("#wlEmail"); if (f) setTimeout(() => f.focus({ preventScroll: true }), 400); },
  statReset: async el => {
    const del = t => { const q = sb.from(t).delete(); return el.dataset.v ? q.eq("source", el.dataset.v) : q.gte("day", "2000-01-01"); };
    await del("funnel_stats");
    if (S.D.hourly != null) { const qh = sb.from("stat_hourly").delete(); await (el.dataset.v ? qh.eq("source", el.dataset.v) : qh.gte("hour", "2000-01-01")); }
    const r = await run(del("visit_stats"), el.dataset.v ? "Besuche mit Quelle „direkt“ zurückgesetzt." : "Alle Besuche zurückgesetzt.");
    S.ui.confirm = null; if (r) reload(); else render();
  },
  funnelSrc: el => { S.ui.funnelSrc = el.dataset.v || ""; render(); },
  statRange: el => { S.ui.statRange = +el.dataset.v; render(); },
  copyText: el => { const t = el.dataset.t; try { navigator.clipboard.writeText(t).then(() => toast("Link kopiert."), () => toast(t)); } catch (e) { toast(t); } },
  copyPlace: () => {
    const t = $("#placeUrl").textContent, ok = () => toast("Link kopiert.");
    const fail = () => { const r = document.createRange(); r.selectNodeContents($("#placeUrl")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast("Link markiert. Jetzt kopieren."); };
    try { navigator.clipboard.writeText(t).then(ok, fail); } catch (e) { fail(); }
  },
  logout: async () => { await sb.auth.signOut(); },
  tab: el => { S.ui.tab = el.dataset.v; S.ui.confirm = null; if (el.dataset.v !== "users") S.ui.user = null; render(); },
  confirm: el => { S.ui.confirm = el.dataset.k || null; render(); },
  wlOpen: el => { const id = el.dataset.id; S.ui.wlOpen = S.ui.wlOpen === id && !el.dataset.scroll ? null : id; S.ui.confirm = null;
    if (el.dataset.scroll) { const w = (S.D.waitlist || []).find(x => x.id === id); if (w) S.ui.wlFilter = "alle"; }
    render(); if (el.dataset.scroll) { const h = document.querySelector(`.wl-head[data-id="${id}"]`); if (h) h.scrollIntoView({ block: "start", behavior: "smooth" }); } },
  inviteResend: async el => { el.disabled = true; const r = await run(sb.rpc("invite_send_mail", { p_email: el.dataset.id }), "Einladungs-Mail an " + el.dataset.id + " ist raus."); if (!r) el.disabled = false; },
  offerPick: el => { if (S.ui.offer) { S.ui.offer.confirm = el.dataset.v || null; render(); } },
  offerAnswer: async el => {
    const o = S.ui.offer; if (!o) return;
    el.disabled = true;
    const payEl = document.querySelector('input[name="offerPay"]:checked'), pay = el.dataset.v === "coaching" && payEl ? payEl.value : "";
    let res = await sb.rpc("offer_answer", { p_token: o.token, p_choice: el.dataset.v, p_pay: pay });
    if (res.error && /PGRST202|Could not find the function/.test((res.error.code || "") + res.error.message)) res = await sb.rpc("offer_answer", { p_token: o.token, p_choice: el.dataset.v });
    const r = await run(Promise.resolve(res));
    if (!r) { el.disabled = false; return; }
    o.data.status = r.data.status; o.data.pay_mode = r.data.pay_mode || pay; o.confirm = null; render(); window.scrollTo(0, 0);
  },
  offerOpen: el => { S.ui.offerEdit = el.dataset.id || null; render(); },
  offerCopy: el => { const t = offerLink(el.dataset.t); try { navigator.clipboard.writeText(t).then(() => toast("Link zum Angebot kopiert."), () => toast(t)); } catch (e) { toast(t); } },
  offerDelete: async el => { S.ui.confirm = null; await run(sb.from("offers").delete().eq("id", el.dataset.id), "Angebot gelöscht."); reload(); },
  reachEdit: () => { S.ui.reachEdit = true; render(); const i = $("#wlReach"); if (i) i.focus(); },
  viewMod: el => { S.ui.viewMod = el.dataset.id; render(); },
  openLesson: el => { const l = getLesson(el.dataset.id); if (!l) return; S.ui.lesson = l.id; S.ui.viewMod = l.module_id; if (S.view !== "kurs") location.hash = "kurs"; else render(); window.scrollTo(0, 0); },
  toggleDone: async el => {
    const id = el.dataset.id, done = progressOf(S.me.id).has(id);
    if (done) await run(sb.from("lesson_progress").delete().eq("user_id", S.me.id).eq("lesson_id", id));
    else await run(sb.from("lesson_progress").insert({ user_id: S.me.id, lesson_id: id }));
    reload();
  },
  download: async el => {
    const r = await run(sb.storage.from("lesson-files").createSignedUrl(el.dataset.path, 120, { download: true }));
    if (r && r.data) location.href = r.data.signedUrl;
  },
  viewAs: el => { S.viewAs = el.dataset.id; S.ui.lesson = null; S.ui.viewMod = null; if (location.hash === "#start") render(); else location.hash = "start"; window.scrollTo(0, 0); },
  viewAsExit: () => { const id = S.viewAs; S.viewAs = null; S.ui.tab = "users"; S.ui.user = id; S.ui.lesson = null; location.hash = "admin"; window.scrollTo(0, 0); },
  openUser: el => { S.ui.tab = "users"; S.ui.user = el.dataset.id || null; S.ui.confirm = null; if (S.view !== "admin") location.hash = "admin"; else render(); window.scrollTo(0, 0); },
  toggleInvite: () => { S.ui.inviteOpen = !S.ui.inviteOpen; render(); },
  delInvite: async el => { await run(sb.from("invites").delete().eq("email", el.dataset.id), "Einladung zurückgezogen."); S.ui.confirm = null; reload(); },
  grant: async el => { await run(sb.from("profiles").update({ invited: true, course_access: true }).eq("id", el.dataset.id), "Aufgenommen. Stell jetzt noch das 1:1-Paket ein."); reload(); },
  pack: async el => {
    const p = S.D.profiles.find(x => x.id === S.ui.user), min = sessionsOf(p.id).length + upcomingOf(p.id).length;
    const v = Math.max(min, Math.min(100, p.package_total + (+el.dataset.d)));
    if (v === p.package_total) return toast("Weniger geht nicht: So viele Sessions sind schon genutzt oder gebucht.", true);
    await run(sb.from("profiles").update({ package_total: v }).eq("id", p.id)); reload();
  },
  unlock: async el => { await run(sb.from("module_unlocks").insert({ user_id: S.ui.user, module_id: el.dataset.id }), "Modul freigeschaltet."); reload(); },
  relock: async el => { await run(sb.from("module_unlocks").delete().eq("user_id", S.ui.user).eq("module_id", el.dataset.id)); reload(); },
  wlInvite: async el => {
    const w = S.D.waitlist.find(x => x.id === el.dataset.id);
    const ebBox = document.getElementById("inv-eb-" + w.id);
    const giveEb = ebBox ? ebBox.checked && !ebBox.disabled : ebDefault(w).want;
    const pack = (S.ui.wlPack == null ? 4 : S.ui.wlPack) + (giveEb ? (CONFIG.earlyBirdExtraSessions || 0) : 0);
    if (!S.D.profiles.some(p => p.email.toLowerCase() === w.email)) {
      const r = await run(sb.from("invites").upsert({ email: w.email, full_name: w.full_name, package_total: pack, course_access: true }));
      if (!r) return;
    }
    const r2 = await run(sb.from("waitlist").update({ status: "invited", early_bird: giveEb }).eq("id", w.id));
    if (!r2) return reload();
    let mailed = false;
    if (S.D.mailReady) {
      const m = await sb.rpc("waitlist_send_invite", { p_id: w.id, p_extra: inviteExtra(giveEb) });
      mailed = !m.error && m.data > 0;
    }
    S.ui.confirm = null;
    toast(wlName(w) + (mailed ? " hat jetzt einen Teilnehmerplatz. Die Mail mit „Konto erstellen“ ist raus." : " hat jetzt einen Teilnehmerplatz."));
    S.ui.lastInvite = { name: wlName(w), email: w.email, early: giveEb, mailed };
    reload();
  },
  wlUnsub: async () => {
    const r = await run(sb.rpc("waitlist_unsubscribe", { p_token: S.ui.unsub.token }));
    if (!r) return;
    S.ui.unsub.done = !!r.data;
    if (r.data && wlGet() === S.ui.unsub.token) { try { localStorage.removeItem(WL_KEY); } catch (e) { /* egal */ } }
    render();
  },
  wlResend: async () => {
    const r = await run(sb.rpc("waitlist_resend_confirmations"));
    if (r) toast(r.data ? `${r.data} Bestätigungs-Mail${r.data === 1 ? "" : "s"} verschickt.` : "Alle Wartenden haben schon bestätigt.");
    S.ui.confirm = null; reload();
  },
  wlStage: async el => {
    await run(sb.from("waitlist").update({ contact_stage: el.dataset.v, contact_at: new Date().toISOString() }).eq("id", el.dataset.id), "Kontakt-Status: " + stageLabel(el.dataset.v)); reload();
  },
  wlFilter: el => { S.ui.wlFilter = el.dataset.v; S.ui.confirm = null; render(); },
  wlResendOne: async el => {
    const w = S.D.waitlist.find(x => x.id === el.dataset.id);
    const r = await run(sb.rpc("waitlist_resend_confirmation", { p_id: w.id }), "Bestätigungs-Mail an " + w.email + " verschickt.");
    if (r) reload();
  },
  wlMailOpen: () => { S.ui.wlMail = !S.ui.wlMail; S.ui.wlMailCheck = null; render(); },
  wlMailBack: () => { S.ui.wlMailCheck = null; render(); },
  wlMailSend: async () => {
    const d = S.ui.wlMailCheck;
    const r = await run(sb.rpc("waitlist_broadcast", { p_subject: d.subject, p_body: d.body, p_only_confirmed: d.only }));
    if (!r) return;
    toast(`Nachricht an ${r.data} ${r.data === 1 ? "Person" : "Personen"} verschickt.`);
    S.ui.wlMail = false; S.ui.wlMailCheck = null; S.ui.wlMailDraft = null; reload();
  },
  wlInviteMail: async el => {
    const w = S.D.waitlist.find(x => x.id === el.dataset.id);
    const r = await run(sb.rpc("waitlist_send_invite", { p_id: w.id, p_extra: inviteExtra(w.early_bird) }), "Einladungs-Mail an " + wlName(w) + " verschickt.");
    if (r) reload();
  },
  wlDelete: async el => {
    const r = await run(sb.from("waitlist").delete().eq("id", el.dataset.id), "Endgültig gelöscht.");
    S.ui.confirm = null; if (r && S.ui.wlEdit === el.dataset.id) S.ui.wlEdit = null; reload();
  },
  wlRestore: async el => { await run(sb.from("waitlist").update({ status: "waiting" }).eq("id", el.dataset.id), "Wieder auf der Warteliste."); reload(); },
  wlEditOpen: el => { S.ui.wlEdit = el.dataset.id || null; S.ui.confirm = null; render(); },
  wlAddOpen: () => { S.ui.wlAdd = !S.ui.wlAdd; render(); },
  delBooking: async el => { await run(sb.from("bookings").delete().eq("id", el.dataset.id), "Termin gelöscht."); S.ui.confirm = null; reload(); },
  delSession: async el => { await run(sb.from("sessions").delete().eq("id", el.dataset.id), "Session gelöscht."); S.ui.confirm = null; reload(); },
  delUser: async el => {
    const r = await run(sb.from("profiles").delete().eq("id", el.dataset.id), "Schüler entfernt. Das Login-Konto löschst du in Supabase unter Authentication → Users.");
    if (r) { S.ui.user = null; S.ui.confirm = null; } reload();
  },
  addModule: async () => {
    const pos = S.D.modules.reduce((a, m) => Math.max(a, m.position), 0) + 1;
    await run(sb.from("modules").insert({ title: "Neues Modul", position: pos, drip_type: "manual" }), "Modul angelegt. Gib ihm oben einen Namen.");
    reload();
  },
  delModule: async el => { await run(sb.from("modules").delete().eq("id", el.dataset.id), "Modul gelöscht."); S.ui.confirm = null; reload(); },
  newLesson: el => { S.ui.editLesson = { id: null, module: el.dataset.id }; render(); window.scrollTo(0, 0); },
  editLesson: el => { const l = el.dataset.id && getLesson(el.dataset.id); S.ui.editLesson = l ? { id: l.id, module: l.module_id } : null; render(); if (l) window.scrollTo(0, 0); },
  delLesson: async el => { await run(sb.from("lessons").delete().eq("id", el.dataset.id), "Lektion gelöscht."); S.ui.confirm = null; reload(); },
  delFile: async el => {
    const f = S.D.files.find(x => x.id === el.dataset.id);
    await run(sb.storage.from("lesson-files").remove([f.storage_path]));
    await run(sb.from("lesson_files").delete().eq("id", f.id), "Datei entfernt."); S.ui.confirm = null; reload();
  },
  extraOpen: () => { S.ui.extraOpen = !S.ui.extraOpen; render(); },
  slotGo: el => { S.ui.pickSlot = el.dataset.id; location.hash = "sessions"; window.scrollTo(0, 0); },
  slotPick: el => { S.ui.pickSlot = el.dataset.id || null; render(); const t = $("#slotTopic"); if (t) t.focus(); },
  bookingCancel: async el => {
    const r = await run(sb.rpc("booking_cancel", { p_booking: el.dataset.id }), "Erledigt. Die Session ist wieder in deinem Paket.");
    S.ui.confirm = null; if (r) reload(); else render();
  },
  bookingDecide: async el => {
    const ok = el.dataset.v === "1";
    await run(sb.rpc("booking_decide", { p_booking: el.dataset.id, p_ok: ok, p_note: "" }), ok ? "Bestätigt. Die Mail mit Kalender-Link ist raus." : "Abgelehnt. Die Zeit ist wieder frei.");
    S.ui.confirm = null; reload();
  },
  slotDel: async el => { await run(sb.from("slots").delete().eq("id", el.dataset.id), "Zeit gelöscht."); S.ui.confirm = null; reload(); },
  slotCancelBooking: async el => {
    const x = S.D.slots.find(y => y.id === el.dataset.id); if (!x) return;
    await run(sb.from("bookings").update({ status: "canceled" }).eq("id", x.booking_id));
    await run(sb.from("slots").update({ booking_id: null }).eq("id", x.id), "Termin abgesagt, die Zeit ist wieder frei. Sag der Person bitte selbst Bescheid.");
    S.ui.confirm = null; reload();
  },
  dl: async el => {
    const d = S.D.downloads.find(x => x.id === el.dataset.id); if (!d) return;
    const r = await run(sb.storage.from("downloads").createSignedUrl(d.storage_path, 300, { download: d.file_name }));
    if (!r || !r.data) return;
    if (S.me.role !== "coach" && !S.viewAs) sb.from("download_log").insert({ download_id: d.id, user_id: S.me.id }).then(() => {});
    location.href = r.data.signedUrl;
  },
  editDl: el => { S.ui.editDl = el.dataset.id || null; render(); window.scrollTo(0, 0); },
  delDl: async el => {
    const d = S.D.downloads.find(x => x.id === el.dataset.id); if (!d) return;
    await run(sb.storage.from("downloads").remove([d.storage_path]));
    await run(sb.from("downloads").delete().eq("id", d.id), "Download gelöscht."); S.ui.confirm = null; if (S.ui.editDl === d.id) S.ui.editDl = null; reload();
  },
  delQuestion: async el => { await run(sb.from("questions").delete().eq("id", el.dataset.id), "Frage gelöscht."); S.ui.confirm = null; reload(); },
  editNews: el => { S.ui.editNews = el.dataset.id || null; render(); window.scrollTo(0, 0); },
  delNews: async el => { await run(sb.from("news").delete().eq("id", el.dataset.id), "News gelöscht."); S.ui.confirm = null; if (S.ui.editNews === el.dataset.id) S.ui.editNews = null; reload(); }
};

const F = {
  wlEdit: async f => {
    const name = f.name.value.trim(), email = f.email.value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Bitte gib eine gültige E-Mail-Adresse ein.", true);
    const r = await run(sb.from("waitlist").update({ full_name: name, email, note: f.note.value.trim(), early_bird: f.eb.checked, ...(f.cnote ? { contact_note: f.cnote.value.trim() } : {}), ...(f.reach ? { reach: f.reach.value.trim().slice(0, 80) } : {}) }).eq("id", f.dataset.id), "Gespeichert.");
    if (r) { S.ui.wlEdit = null; reload(); }
  },
  wlAdd: async f => {
    const name = f.name.value.trim(), email = f.email.value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Bitte gib eine gültige E-Mail-Adresse ein.", true);
    if ((S.D.waitlist || []).some(w => w.email === email)) return toast("Diese E-Mail-Adresse steht schon auf der Warteliste.", true);
    const r = await run(sb.from("waitlist").insert({ full_name: name, email, note: f.note.value.trim() }), (name || email) + " steht jetzt auf der Warteliste.");
    if (r) { S.ui.wlAdd = false; reload(); }
  },
  wlMail: f => {
    const subject = f.subject.value.trim(), body = f.body.value.trim(), only = f.only.checked;
    S.ui.wlMailDraft = { subject, body, only };
    if (!subject || !body) return toast("Bitte Betreff und Text ausfüllen.", true);
    const n = (S.D.waitlist || []).filter(w => w.status === "waiting" && (!only || w.confirmed_at)).length;
    if (!n) return toast(only ? "Noch niemand hat bestätigt. Nimm das Häkchen raus oder schick erst die Bestätigungen." : "Gerade wartet niemand.", true);
    S.ui.wlMailCheck = { subject, body, only, n }; render();
  },
  waitlist: async f => {
    if (f.website.value) return; // Spam-Schutz
    step("abgeschickt");
    const name = f.name ? f.name.value.trim() : "", email = f.email.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { step("fehler"); return toast("Bitte gib eine gültige E-Mail-Adresse ein.", true); }
    const args = { p_name: name, p_email: email, p_note: f.note ? f.note.value.trim() : "" };
    let res = await sb.rpc("join_waitlist", { ...args, p_source: S.src || visitSource() });
    if (res.error && /PGRST202|Could not find the function/.test((res.error.code || "") + res.error.message)) res = await sb.rpc("join_waitlist", args);
    const r = await run(Promise.resolve(res));
    if (!r) { step("fehler"); return; }
    const d = r.data;
    if (d.already) {
      toast(d.status === "waiting" ? "Diese E-Mail-Adresse steht schon auf der Warteliste" + (showPlace(d.position) ? ", Nr. " + d.position : "") + "." : d.status === "invited" ? "Du bist schon eingeladen! Registriere dich mit dieser E-Mail-Adresse." : "Diese E-Mail-Adresse steht nicht mehr auf der Warteliste. Schreib mir, wenn du wieder drauf möchtest.");
      return;
    }
    wlSet(d.token); S.ui.wlToken = d.token;
    await loadLanding(); render(); toast(giftHero() ? "Fast geschafft: Schau in dein Postfach." : showPlace(d.position) ? "Du bist Nr. " + d.position + " auf der Warteliste." : "Du bist auf der Warteliste.");
    const box = $("#wlBox"); if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
  },
  offerEdit: async f => {
    const wid = f.dataset.wid, oid = f.dataset.oid, w = (S.D.waitlist || []).find(x => x.id === wid) || {};
    const num = n => Math.max(0, Math.round(+String(f[n].value).replace(",", ".") || 0));
    const fullOn = f.fullOn ? f.fullOn.checked : true, singleOn = f.singleOn ? f.singleOn.checked : true;
    const row = { name: f.name.value.trim(), note: f.note.value.trim(), plan: parsePlan(f.plan.value),
      full_price: fullOn ? num("full") : 0, full_was: fullOn ? num("was") : 0, full_label: f.label.value.trim(), once_price: fullOn ? num("once") : 0, months: fullOn ? Math.min(12, num("months")) : 0, single_price: singleOn ? num("single") : 0,
      valid_until: f.until.value || null, updated_at: new Date().toISOString() };
    if (!row.full_price && !row.single_price) return toast("Bitte mindestens eine Option mit Preis anbieten.", true);
    const r = oid ? await run(sb.from("offers").update(row).eq("id", oid), "Angebot gespeichert.")
      : await run(sb.from("offers").insert({ ...row, waitlist_id: wid, email: w.email || "" }), "Angebot erstellt. Link kopieren und mitschicken.");
    if (r) { S.ui.offerEdit = null; reload(); }
  },
  wlReach: async f => {
    const v = f.reach.value.trim(), token = S.wl && S.wl.token;
    if (!token) return;
    const r = await run(sb.rpc("waitlist_set_reach", { p_token: token, p_reach: v }));
    if (!r) return;
    S.wl.me.reach = v; S.ui.reachEdit = false; render(); toast(v ? "Danke, gespeichert." : "Gelöscht.");
  },
  myName: async f => {
    const name = f.name.value.trim();
    if (!name) return toast("Bitte gib einen Namen ein.", true);
    await run(sb.rpc("set_my_name", { p_name: name }), "Gespeichert."); reload();
  },
  myPw: async f => {
    const pw = f.pw.value, pw2 = f.pw2.value;
    if (pw.length < 8) return toast("Das Passwort muss mindestens 8 Zeichen haben.", true);
    if (pw !== pw2) return toast("Die beiden Passwörter stimmen nicht überein.", true);
    const r = await run(sb.auth.updateUser({ password: pw }), "Neues Passwort gespeichert.");
    if (r) f.reset();
  },
  booking: async f => {
    const date = f.date.value, time = f.time.value, topic = f.topic.value.trim();
    if (!date || !time) return toast("Bitte Datum und Uhrzeit angeben.", true);
    const p = S.D.profiles.find(x => x.id === S.ui.user);
    if (leftFor(p) <= 0) return toast("Das Paket ist aufgebraucht. Erhöhe zuerst die Zahl der Sessions.", true);
    const starts_at = new Date(date + "T" + time).toISOString();
    await run(sb.from("bookings").insert({ user_id: S.ui.user, starts_at, topic }), "Termin eingetragen."); reload();
  },
  login: async f => {
    const email = f.email.value.trim(), password = f.pw.value;
    if (!email || !password) return toast("Bitte E-Mail und Passwort eingeben.", true);
    await run(sb.auth.signInWithPassword({ email, password }));
  },
  register: async f => {
    const name = f.name.value.trim(), email = f.email.value.trim(), password = f.pw.value;
    if (!name) return toast("Bitte gib deinen Namen ein.", true);
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Bitte gib eine gültige E-Mail-Adresse ein.", true);
    if (password.length < 8) return toast("Das Passwort muss mindestens 8 Zeichen haben.", true);
    const r = await run(sb.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: location.origin + location.pathname } }));
    if (r && !(r.data && r.data.session)) { S.ui.msg.sent = "Wir haben dir eine E-Mail an " + email + " geschickt. Klick auf den Link darin, um dein Konto zu bestätigen. Danach kannst du dich anmelden."; S.authView = "sent"; render(); }
  },
  forgot: async f => {
    const email = f.email.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Bitte gib eine gültige E-Mail-Adresse ein.", true);
    const r = await run(sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
    if (r) { S.ui.msg.sent = "Falls es ein Konto für " + email + " gibt, ist eine E-Mail mit einem Link zum Zurücksetzen unterwegs."; S.authView = "sent"; render(); }
  },
  recovery: async f => {
    const password = f.pw.value;
    if (password.length < 8) return toast("Das Passwort muss mindestens 8 Zeichen haben.", true);
    const r = await run(sb.auth.updateUser({ password }), "Neues Passwort gespeichert.");
    if (r) { S.ui.recovery = false; history.replaceState(null, "", location.pathname + "#start"); await reload(); }
  },
  question: async f => {
    const body = f.body.value.trim();
    if (!body) return f.body.focus();
    const r = await run(sb.from("questions").insert({ user_id: S.me.id, lesson_id: f.dataset.lesson, body }), "Frage gesendet. Die Antwort erscheint hier.");
    if (r) reload();
  },
  invite: async f => {
    const email = f.email.value.trim().toLowerCase(), pack = parseInt(f.pack.value, 10);
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Bitte gib eine gültige E-Mail-Adresse ein.", true);
    if (!(pack >= 0)) return toast("Bitte gib die Zahl der 1:1s an (0 oder mehr).", true);
    const ex = S.D.profiles.find(p => p.email.toLowerCase() === email);
    if (ex) return toast(ex.role === "coach" ? "Das ist dein Coach-Konto. Zum Testen als Schüler nimm eine zweite Adresse, z. B. deine Gmail-Adresse mit +schueler vor dem @." : "Diese Person hat schon ein Konto. Du findest sie in der Liste.", true);
    const r = await run(sb.from("invites").insert({ email, full_name: f.name.value.trim(), package_total: pack, course_access: f.course.checked, ...(f.early && f.early.checked ? { early_access: true } : {}) }));
    if (!r) return;
    const m = S.D.mailReady ? await sb.rpc("invite_send_mail", { p_email: email }) : { error: true };
    toast(m.error ? "Eingeladen. Die Mail ging nicht raus: Schick " + email + " selbst den Link " + location.origin + "/#registrieren." : "Eingeladen. Die Einladungs-Mail an " + email + " ist raus.", !!m.error);
    S.ui.inviteOpen = false; reload();
  },
  session: async f => {
    const held_on = f.date.value, topic = f.topic.value.trim(), notes = f.notes.value.trim(), tasks = lines(f.tasks.value);
    if (!held_on || !topic) return toast("Bitte Datum und Thema ausfüllen.", true);
    const r = await run(sb.from("sessions").insert({ user_id: S.ui.user, held_on, topic, notes }).select().single());
    if (!r) return;
    if (tasks.length) await run(sb.from("session_tasks").insert(tasks.map((body, i) => ({ session_id: r.data.id, body, position: i }))));
    toast("Session gespeichert."); reload();
  },
  editUser: async f => {
    const name = f.name.value.trim();
    if (!name) return toast("Bitte gib einen Namen ein.", true);
    await run(sb.from("profiles").update({ full_name: name }).eq("id", S.ui.user), "Gespeichert."); reload();
  },
  lesson: async f => {
    const title = f.title.value.trim(), dur = parseDur(f.dur.value), module_id = f.module.value;
    if (!title) return toast("Bitte gib einen Titel ein.", true);
    if (dur == null) return toast("Bitte gib die Dauer als Minuten:Sekunden ein, z. B. 10:30.", true);
    const row = { title, duration_seconds: dur, module_id, video_id: f.video.value.trim() || null, points: lines(f.points.value) };
    const ed = S.ui.editLesson;
    if (ed.id) {
      const old = getLesson(ed.id);
      if (old.module_id !== module_id) row.position = lessonsOf({ id: module_id }).reduce((a, l) => Math.max(a, l.position), 0) + 1;
      const r = await run(sb.from("lessons").update(row).eq("id", ed.id), "Gespeichert.");
      if (r) S.ui.editLesson = { id: ed.id, module: module_id };
    } else {
      row.position = lessonsOf({ id: module_id }).reduce((a, l) => Math.max(a, l.position), 0) + 1;
      const r = await run(sb.from("lessons").insert(row).select().single(), "Lektion angelegt. Jetzt kannst du Material hochladen.");
      if (r) S.ui.editLesson = { id: r.data.id, module: module_id };
    }
    reload();
  },
  answer: async f => {
    const answer = f.answer.value.trim();
    if (!answer) return f.answer.focus();
    await run(sb.from("questions").update({ answer, answered_at: new Date().toISOString() }).eq("id", f.dataset.id), "Antwort gesendet."); reload();
  },
  extraReq: async f => {
    const n = parseInt((f.querySelector("input[name=count]:checked") || {}).value, 10) || 1;
    const r = await run(sb.rpc("request_extra_sessions", { p_count: n, p_note: f.note.value.trim() }), "Angefragt! Ich melde mich mit der Rechnung bei dir.");
    if (r) { S.ui.extraOpen = false; render(); }
  },
  slotBook: async f => {
    if (!S.ui.pickSlot) return;
    const r = await run(sb.rpc("slot_book", { p_slot: S.ui.pickSlot, p_topic: f.topic.value.trim() }), "Angefragt! Ich bestätige dir den Termin per Mail.");
    S.ui.pickSlot = null; reload(); if (r) window.scrollTo(0, 0);
  },
  slotAdd: async f => {
    if (!f.when.value) return toast("Bitte Datum und Uhrzeit wählen.", true);
    const minutes = parseInt(f.minutes.value, 10) || 60, n = parseInt(f.repeat.value, 10) || 1, base = new Date(f.when.value);
    if (base.getTime() < Date.now()) return toast("Die Zeit liegt in der Vergangenheit.", true);
    const rows = Array.from({ length: n }, (_, i) => { const d = new Date(base); d.setDate(d.getDate() + 7 * i); return { starts_at: d.toISOString(), minutes }; })
      .filter(r => !(S.D.slots || []).some(x => new Date(x.starts_at).getTime() === new Date(r.starts_at).getTime()));
    if (!rows.length) return toast("Diese Zeit ist schon eingestellt.", true);
    await run(sb.from("slots").insert(rows), rows.length === 1 ? "Zeit eingestellt." : rows.length + " Zeiten eingestellt."); reload();
  },
  dlSave: async f => {
    const e = S.ui.editDl && S.D.downloads.find(d => d.id === S.ui.editDl);
    const title = f.title.value.trim(), category = f.category.value.trim() || "Templates", file = f.file.files && f.file.files[0];
    if (!title) return toast("Bitte einen Titel eingeben.", true);
    if (!e && !file) return toast("Bitte eine Datei auswählen.", true);
    if (file && file.size > 200 * 1024 * 1024) return toast("Die Datei ist größer als 200 MB.", true);
    const row = { title, category, version: f.version.value.trim(), description: f.description.value.trim(), published: f.published.checked, updated_at: new Date().toISOString() };
    if (file) {
      const path = Date.now() + "-" + file.name.replace(/[^\w.\-]+/g, "_");
      toast("Lädt hoch …");
      const up = await run(sb.storage.from("downloads").upload(path, file, { upsert: false, contentType: file.type || "application/octet-stream" }));
      if (!up) return;
      Object.assign(row, { file_name: file.name, storage_path: path, size_bytes: file.size });
    }
    const ok = e ? await run(sb.from("downloads").update(row).eq("id", e.id), "Gespeichert.") : await run(sb.from("downloads").insert(row), "Hochgeladen.");
    if (!ok) { if (file) await sb.storage.from("downloads").remove([row.storage_path]); return; }
    if (e && file) await sb.storage.from("downloads").remove([e.storage_path]);
    S.ui.editDl = null; reload();
  },
  news: async f => {
    const title = f.title.value.trim(), body = f.body.value.trim();
    if (!title || !body) return toast("Bitte Überschrift und Text ausfüllen.", true);
    if (S.ui.editNews) await run(sb.from("news").update({ title, body }).eq("id", S.ui.editNews), "Änderungen gespeichert.");
    else await run(sb.from("news").insert({ title, body }), "Veröffentlicht.");
    S.ui.editNews = null; reload();
  }
};

/* ---------- Ereignisse ---------- */
// In der Schüleransicht nur Navigation erlauben, nichts speichern
const VIEWAS_OK = new Set(["viewMod", "openLesson", "download", "dl", "slotGo", "copyText", "viewAsExit", "reloadPage"]);
const viewAsBlocked = () => { toast("Das ist nur die Schüleransicht. Hier wird nichts gespeichert.", true); };
document.addEventListener("click", e => {
  if (e.target.closest('a[target="_blank"]')) return;
  const el = e.target.closest("[data-a]");
  if (!el || el.disabled) return;
  if (S.viewAs && S.view !== "admin" && !VIEWAS_OK.has(el.dataset.a)) { e.preventDefault(); return viewAsBlocked(); }
  const fn = A[el.dataset.a];
  if (fn) { e.preventDefault(); fn(el, e); }
});
function showTip(g) {
  const tip = $("#chartTip"), wrap = g && g.closest(".chart-wrap");
  if (!tip || !wrap) return;
  tip.textContent = g.dataset.tip; tip.hidden = false;
  const r = g.getBoundingClientRect(), w = wrap.getBoundingClientRect();
  const x = Math.min(Math.max(r.left + r.width / 2 - w.left, 80), w.width - 80);
  tip.style.left = x + "px"; tip.style.top = "0px";
  document.querySelectorAll(".chart .bar.on").forEach(b => b.classList.remove("on")); g.classList.add("on");
}
function hideTip() { const tip = $("#chartTip"); if (tip) tip.hidden = true; document.querySelectorAll(".chart .bar.on").forEach(b => b.classList.remove("on")); }
document.addEventListener("pointerover", e => { const g = e.target.closest && e.target.closest(".chart .bar"); if (g) showTip(g); });
document.addEventListener("pointerleave", e => { if (e.target.classList && e.target.classList.contains("chart")) hideTip(); }, true);
document.addEventListener("focusin", e => { const g = e.target.closest && e.target.closest(".chart .bar"); if (g) showTip(g); else hideTip(); });

document.addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  const tr = e.target.closest && e.target.closest("tr[data-a], [role=button][data-a]");
  if (tr && e.target === tr) { e.preventDefault(); A[tr.dataset.a](tr); }
});
document.addEventListener("submit", async e => {
  const f = e.target.closest("form[data-f]");
  if (!f) return;
  e.preventDefault();
  if (S.viewAs && S.view !== "admin") return viewAsBlocked();
  const btn = f.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try { await F[f.dataset.f](f); } finally { if (btn && document.contains(btn)) btn.disabled = false; }
});
document.addEventListener("change", async e => {
  const t = e.target;
  if (S.viewAs && S.view !== "admin" && !t.closest("[data-a]")) { if (t.type === "checkbox") t.checked = !t.checked; render(); return viewAsBlocked(); }
  if (t.dataset.task) {
    const r = await run(sb.rpc("set_task_done", { p_task: t.dataset.task, p_done: t.checked }));
    if (r) reload(); else t.checked = !t.checked;
  } else if (t.dataset.wlpack != null) {
    const v = parseInt(t.value, 10); S.ui.wlPack = v >= 0 ? v : 4;
  } else if (t.dataset.prep != null) {
    const k = "pc-prep-" + S.me.id; let d = [];
    try { d = JSON.parse(localStorage.getItem(k) || "[]"); } catch (e) { d = []; }
    const i = +t.dataset.prep; d = t.checked ? [...new Set([...d, i])] : d.filter(x => x !== i);
    try { localStorage.setItem(k, JSON.stringify(d)); } catch (e) { /* egal */ }
  } else if (t.dataset.stage) {
    const stage = t.value, patch = { contact_stage: stage, contact_at: new Date().toISOString() };
    await run(sb.from("waitlist").update(patch).eq("id", t.dataset.stage), "Kontakt-Status: " + stageLabel(stage)); reload();
  } else if (t.dataset.callat) {
    const v = t.value ? new Date(t.value).toISOString() : null;
    await run(sb.from("waitlist").update({ call_at: v }).eq("id", t.dataset.callat), "Termin gespeichert."); reload();
  } else if (t.dataset.until !== undefined && t.dataset.until) {
    await run(sb.from("profiles").update({ access_until: t.value || null }).eq("id", t.dataset.until), t.value ? "Zugang bis " + fmtY(t.value) + " gespeichert." : "Zugang wieder auf Standard."); reload();
  } else if (t.dataset.started) {
    if (!t.value) return;
    await run(sb.from("profiles").update({ started_at: t.value }).eq("id", t.dataset.started), "Gespeichert."); reload();
  } else if (t.dataset.early) {
    await run(sb.from("profiles").update({ early_access: t.checked }).eq("id", t.dataset.early), t.checked ? "Sieht den Kurs ab sofort." : "Sieht bis zum Start die Countdown-Seite."); reload();
  } else if (t.dataset.access) {
    await run(sb.from("profiles").update({ course_access: t.checked }).eq("id", t.dataset.access)); reload();
  } else if (t.dataset.mt) {
    const v = t.value.trim(); if (!v) return;
    await run(sb.from("modules").update({ title: v }).eq("id", t.dataset.mt), "Gespeichert."); reload();
  } else if (t.dataset.drip) {
    const m = S.D.modules.find(x => x.id === t.dataset.drip), type = t.value;
    const drip_value = type === "days" ? (m.drip_value || 7) : type === "sessions" ? (m.drip_value || 1) : null;
    await run(sb.from("modules").update({ drip_type: type, drip_value }).eq("id", m.id), "Freischaltung gespeichert."); reload();
  } else if (t.dataset.dripn) {
    const v = parseInt(t.value, 10); if (!(v >= 1)) return toast("Bitte eine Zahl ab 1 eingeben.", true);
    await run(sb.from("modules").update({ drip_value: v }).eq("id", t.dataset.dripn), "Freischaltung gespeichert."); reload();
  } else if (t.dataset.upload && t.files && t.files[0]) {
    const file = t.files[0], lid = t.dataset.upload;
    if (file.size > 50 * 1024 * 1024) return toast("Die Datei ist größer als 50 MB.", true);
    const safe = file.name.replace(/[^\w.\-]+/g, "_"), path = lid + "/" + Date.now() + "-" + safe;
    toast("Lädt hoch …");
    const up = await run(sb.storage.from("lesson-files").upload(path, file, { upsert: false }));
    if (!up) return;
    await run(sb.from("lesson_files").insert({ lesson_id: lid, file_name: file.name, storage_path: path }), "Datei hochgeladen."); reload();
  }
});
$("#logout").addEventListener("click", () => { if (S.viewAs && S.view !== "admin") return viewAsBlocked(); A.logout(); });

/* ---------- Navigation ---------- */
const VIEWS = ["start", "kurs", "sessions", "downloads", "news", "konto", "admin", "bald"];
function route() {
  const h = location.hash.replace("#", "");
  if (/access_token|error_description|type=/.test(h)) return;
  const ao = /^angebot-([a-z0-9-]{6,60})$/.exec(h);
  if (ao) { if (!S.ui.offer || S.ui.offer.token !== ao[1]) { S.ui.offer = { token: ao[1] }; loadOffer(); } else render(); return; }
  S.ui.offer = null;
  if (!S.session) {
    S.ui.unsub = null;
    const m = /^platz-([0-9a-f-]{36})$/.exec(h);
    if (m) { S.ui.wlToken = m[1]; wlSet(m[1]); S.showAuth = false; loadLanding().then(render); return; }
    const c = /^bestaetigen-([0-9a-f-]{36})$/.exec(h);
    if (c) {
      S.showAuth = false;
      sb.rpc("waitlist_confirm", { p_token: c[1] }).then(async res => {
        history.replaceState(null, "", location.pathname + "#platz-" + c[1]);
        if (res.data) { S.ui.wlToken = c[1]; wlSet(c[1]); }
        await loadLanding(); render();
        if (res.error) toast(errText(res.error), true);
        else if (!res.data) toast("Dieser Link ist nicht mehr gültig.", true);
        else { toast(res.data.status === "waiting" ? (giftHero() ? "Danke, deine Adresse ist bestätigt. Hier ist dein PDF." : showPlace(res.data.position) ? "Danke, dein Eintrag ist bestätigt. Du bist Nr. " + res.data.position + " auf der Warteliste." : "Danke, dein Eintrag ist bestätigt.") : "Danke, dein Eintrag ist bestätigt."); const box = $("#wlBox"); if (box) box.scrollIntoView({ block: "center" }); }
      });
      return;
    }
    const u = /^abmelden-([0-9a-f-]{36})$/.exec(h);
    if (u) { S.showAuth = false; S.ui.unsub = { token: u[1], done: null }; render(); return; }
    if (h === "nicht-zaehlen") {
      try { localStorage.setItem("pc-notrack", "1"); } catch (e) { /* egal */ }
      tracked = true; history.replaceState(null, "", location.pathname);
      loadLanding().then(() => { render(); toast("Erledigt: Deine Besuche auf diesem Gerät werden nicht mehr gezählt."); });
      return;
    }
    if (h === "registrieren") { S.showAuth = true; S.authView = "register"; render(); return; }
    S.showAuth = h === "login";
    if (h === "vorschau") S.preview = true;
    if (!S.showAuth) { trackVisit(); loadLanding().then(render); return; }
    render(); return;
  }
  S.view = VIEWS.includes(h) ? h : "start";
  S.ui.confirm = null;
  render(); window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

/* ---------- Admin aktualisiert sich selbst ---------- */
let liveBusy = false;
const liveSig = () => { const D = S.D || {}; return JSON.stringify([D.visits, D.waitlist, D.questions, D.profiles, D.invites, D.mailLog]); };
async function liveRefresh() {
  if (liveBusy || document.hidden || !S.session || !S.me || S.me.role !== "coach" || S.view !== "admin" || !S.D) return;
  const ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return; // nicht beim Tippen stören
  if (S.ui.offerEdit || S.ui.wlMail || S.ui.wlEdit || S.ui.wlAdd || S.ui.confirm || S.ui.editLesson || S.ui.editNews) return;
  liveBusy = true;
  try {
    const before = liveSig(), known = new Set((S.D.waitlist || []).map(w => w.id));
    const prevMe = S.me;
    await refreshMe(); if (!S.me) { S.me = prevMe; return; }
    await load();
    if (liveSig() === before || S.view !== "admin") return;
    const fresh = (S.D.waitlist || []).filter(w => !known.has(w.id));
    const open = [...document.querySelectorAll("#app details")].map(d => d.open), y = window.scrollY;
    render();
    document.querySelectorAll("#app details").forEach((d, i) => { if (open[i]) d.open = true; });
    window.scrollTo(0, y);
    if (fresh.length) toast(fresh.length === 1 ? "Neu auf der Warteliste: " + wlName(fresh[0]) : fresh.length + " neue Einträge auf der Warteliste");
  } catch (e) { /* nächster Versuch beim nächsten Takt */ }
  finally { liveBusy = false; }
}
setInterval(liveRefresh, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) liveRefresh(); });

/* ---------- Start ---------- */
sb.auth.onAuthStateChange((event, session) => {
  if (event === "PASSWORD_RECOVERY") { S.ui.recovery = true; S.session = session; render(); return; }
  const had = S.session && S.session.user.id, now = session && session.user.id;
  S.session = session;
  if (!session) { S.me = null; S.D = null; S.authView = "login"; if (had) { S.showAuth = false; history.replaceState(null, "", location.pathname); route(); } return; }
  if (had !== now) {
    S.meLoading = true;
    setTimeout(async () => {
      S.D = null; render();
      await reload();
      if (/access_token|type=/.test(location.hash)) history.replaceState(null, "", location.pathname + "#start");
      route();
    }, 0);
  }
});
(async () => {
  const { data } = await sb.auth.getSession();
  if (!data.session) { S.session = null; route(); }
})();
})();
