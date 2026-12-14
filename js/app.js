import { auth, db, ADMINS, login, logout, onAuthStateChanged, doc, getDoc, getDocs, setDoc, deleteDoc,
  collection, writeBatch, onSnapshot, serverTimestamp } from './firebase.js';
import { initMatrix, viewMatrix, viewRonde, importMatrix2026, saveConfig, DEFAULT_CFG } from './matrix.js';

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (a != null && b) ? Math.round(1000 * a / b) / 10 : null;
const fmtPct = v => v == null ? '–' : v.toLocaleString('nl-BE', { maximumFractionDigits: 1 }) + '%';
const key = n => (n || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const fmtDate = d => d ? new Date(d).toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); }
let unsub = []; const cleanup = () => { unsub.forEach(f => f()); unsub = []; };

/* ---------- state ---------- */
const S = { user: null, role: null, editions: null, songs: null };
const isAdmin = () => S.role === 'admin';
const isMember = () => S.role === 'admin' || S.role === 'lid';

async function loadEditions(force) {
  if (S.editions && !force) return S.editions;
  const [snap, lsnap] = await Promise.all([getDocs(collection(db, 'editions')), getDocs(collection(db, 'teamLinks')).catch(() => ({ docs: [] }))]);
  S.links = Object.fromEntries(lsnap.docs.map(d => [d.id, d.data().to]));
  S.editions = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.year - a.year);
  // gekoppelde ploegen (doorstarts, andere schrijfwijze) krijgen één key
  for (const e of S.editions) {
    for (const t of e.ranking || []) { t.ownKey ||= t.key; t.key = canon(t.ownKey); }
    if (e.winnerKey) { e.ownWinnerKey ||= e.winnerKey; e.winnerKey = canon(e.ownWinnerKey); }
  }
  return S.editions;
}
// volgt koppelingen a -> b -> c tot de hoofdploeg
function canon(k) {
  const seen = new Set();
  while (S.links?.[k] && !seen.has(k)) { seen.add(k); k = S.links[k]; }
  return k;
}
// alle ploegen ooit, samengevoegd volgens de koppelingen
function allTeams(eds) {
  const T = {};
  for (const e of [...eds].filter(x => x.status === 'archief').sort((a, b) => a.year - b.year)) {
    for (const t of e.ranking || []) {
      const r = (T[t.key] ||= { key: t.key, name: t.name, names: new Set(), own: new Set(), years: [], wins: 0, podium: 0, bestRank: null, best: null, last: 0 });
      r.name = t.name; r.last = e.year; r.names.add(t.name); r.own.add(t.ownKey); r.years.push(e.year);
      if (t.rank === 1) r.wins++; if (t.rank <= 3) r.podium++;
      if (r.bestRank == null || t.rank < r.bestRank) r.bestRank = t.rank;
      const p = pct(t.total, e.maxPoints); if (p != null && (r.best == null || p > r.best)) r.best = p;
    }
  }
  return Object.values(T);
}
async function loadSongs() {
  if (S.songs) return S.songs;
  const snap = await getDocs(collection(db, 'archive'));
  S.songs = [];
  snap.docs.forEach(d => { const { year, songs = [] } = d.data(); songs.forEach(s => S.songs.push({ ...s, year })); });
  // tafelrondes 2026: artiest staat in de titel ("David Bowie – \"Heroes\"")
  S.songs.forEach(s => { const m = !s.artist && String(s.title || '').match(/^(.+?)\s+[–-]\s+(.+)$/);
    if (m) { s.artist = m[1].trim(); s.title = m[2].trim().replace(/^"(.*)"$/, '$1'); } });
  // een ronde waar elk nummer 0/0 heeft, is nog niet geteld (bv. 2026): geen data, geen krakers
  const byRound = {};
  S.songs.forEach(s => (byRound[s.year + '|' + s.round] ||= []).push(s));
  Object.values(byRound).forEach(r => {
    if (r.length > 2 && r.every(s => !s.okA && !s.okT)) r.forEach(s => { s.okA = s.okT = null; s.label = ''; });
  });
  return S.songs;
}
const activeEdition = () => (S.editions || []).find(e => e.status !== 'archief');
function songPct(s, teams) {
  const p = [s.okA, s.okT].filter(v => typeof v === 'number');
  return p.length && teams ? Math.round(100 * p.reduce((a, b) => a + b, 0) / p.length / teams) : null;
}

/* ---------- M3-bouwstenen ---------- */
const ICONS = {
  back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  search: 'M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  play: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z',
  headphones: 'M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z',
  close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'
};
const svg = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
const backLink = (href, label) => `<a class="back" href="${href}">${svg('back')}${esc(label)}</a>`;
// tabel op brede schermen, lijst op gsm (CSS kiest)
const both = (wide, compact) => `<div class="wide-only">${wide}</div><div class="compact-only">${compact}</div>`;
const searchBar = (id, ph) => `<div class="search">${svg('search')}<input id="${id}" type="search" placeholder="${esc(ph)}" aria-label="${esc(ph)}" autocomplete="off"><button class="clear" id="${id}X" hidden aria-label="Wissen">${svg('close')}</button></div>`;
function wireSearch(id, run) {
  const i = $('#' + id), x = $('#' + id + 'X');
  i.oninput = () => { x.hidden = !i.value; run(); };
  x.onclick = () => { i.value = ''; x.hidden = true; i.focus(); run(); };
}

/* ---------- auth ---------- */
// Het archief is publiek: zonder login kan iedereen alles lezen. Teamleden loggen in via #/login
// (staat bewust niet in het menu) om te koppelen en te beheren.
onAuthStateChanged(auth, async user => {
  S.user = user; S.role = 'publiek'; S.editions = null; S.songs = null;
  S.scorer = null; S.scorerName = '';
  const mail = (user?.email || '').toLowerCase();
  if (user && ADMINS.includes(mail)) { S.role = 'admin'; S.scorer = 'maxim'; S.scorerName = 'Maxim'; }
  else if (user) {
    try {
      const m = await getDoc(doc(db, 'members', mail));
      if (m.exists()) { S.role = 'lid'; S.scorerName = m.data().name || mail.split('@')[0]; S.scorer = key(S.scorerName).split(' ')[0]; }
    } catch (e) { /* geen teamlid */ }
    if (!isMember()) toast(`${mail} staat niet in het KIPZ-team`);
  }
  $('#nav').hidden = false;
  $('#userBtn').hidden = !user;
  if (user) $('#userBtn').textContent = `${user.displayName?.split(' ')[0] || mail} · ${({ admin: 'beheer', lid: 'lid' })[S.role] || 'geen teamlid'} · uitloggen`;
  document.querySelectorAll('[data-admin]').forEach(el => el.hidden = !isAdmin());
  if (location.hash === '#/login' && isMember()) location.hash = '#/';
  route();
});
$('#userBtn').onclick = () => logout();

function viewLogin() {
  if (isMember()) { location.hash = '#/'; return; }
  app.innerHTML = `<div class="login">
    <div class="big">KIPZ<span>.</span></div>
    <p class="muted">Inloggen voor het KIPZ-team.</p>
    <button class="btn" id="loginBtn">Inloggen met Google</button></div>`;
  $('#loginBtn').onclick = () => login().catch(e => toast('Inloggen mislukt: ' + e.code));
}

/* ---------- router ---------- */
// Matrix staat voorlopig uit: zet op true om ze terug te tonen (menu, routes, beheer).
const MATRIX_ON = false;
// Volgende editie (2027: ploegen, editie aanmaken) staat voorlopig uit.
const NEXT_ON = false;
initMatrix({ S, app, esc, toast, $, loadEditions, loadSongs, isAdmin, addUnsub: f => unsub.push(f) });
const routes = {
  ...(MATRIX_ON ? { matrix: viewMatrix, ronde: viewRonde } : {}),
  '': viewHome, login: viewLogin, archief: viewArchief, editie: viewEditie, ploeg: viewPloeg,
  nummers: viewNummers, artiest: viewArtiest, ploegen: viewAllePloegen, beheer: viewBeheer,
  ...(NEXT_ON ? { inschrijvingen: viewPloegen } : {})
};
async function route() {
  if (!S.role) return;
  cleanup(); SONGREG.length = 0; $('#sheet')?.open && $('#sheet').close();
  const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#/' + ({ ronde: 'matrix', editie: 'archief', ploeg: 'ploegen', artiest: 'nummers' }[name] || name || '')));
  const fn = routes[name] || viewHome;
  app.innerHTML = '<p class="muted center">Laden…</p>';
  try { await fn(...args); } catch (e) { console.error(e); app.innerHTML = `<div class="card"><h2>Er ging iets mis</h2><p class="muted">${esc(e.message)}</p></div>`; }
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ---------- views ---------- */
/* ---------- mijn ploeg (bewaard in deze browser) ---------- */
const MY = {
  get() { try { const k = localStorage.getItem('kipz.mijnploeg'); return k ? canon(k) : null; } catch { return null; } },
  set(k) { try { k ? localStorage.setItem('kipz.mijnploeg', k) : localStorage.removeItem('kipz.mijnploeg'); } catch {} }
};
const ord = n => n + 'e';

/* ---------- weetjes ---------- */
function weetjes(eds, songs, teams) {
  const F = [];
  const E = eds.filter(e => e.status === 'archief' && e.ranking?.length);
  const songLink = s => `<b>${esc(s.artist)}${s.artist && s.title ? ' – ' : ''}${esc(s.title)}</b>`;
  const tLink = t => `<a href="#/ploeg/${encodeURIComponent(t.key)}">${esc(t.name)}</a>`;
  songs.forEach(s => {
    const p = songPct(s, teamsOf(s)); if (p == null || !s.artist) return;
    const best = Math.max(s.okA ?? 0, s.okT ?? 0);
    if (best === 0) F.push(`In <a href="#/editie/${s.year}">${s.year}</a> herkende geen enkele ploeg ${songLink(s)} (${esc(s.round)}).`);
    else if (best === 1) F.push(`In <a href="#/editie/${s.year}">${s.year}</a> was er maar één ploeg die ${songLink(s)} wist (${esc(s.round)}).`);
    else if (p === 100) F.push(`In <a href="#/editie/${s.year}">${s.year}</a> wist elke ploeg ${songLink(s)}.`);
  });
  artistIndex(songs).filter(a => a.songs.length >= 4).forEach(a =>
    F.push(`<a href="#/artiest/${encodeURIComponent(a.key)}">${esc(a.name)}</a> werd al ${a.songs.length} keer gevraagd, in ${a.years.length} edities. Gemiddeld wist ${a.avg}% het.`));
  teams.filter(t => t.wins >= 2).forEach(t => F.push(`${tLink(t)} won KIPZ al ${t.wins} keer.`));
  teams.filter(t => t.years.length >= 7).forEach(t => F.push(`${tLink(t)} deed al ${t.years.length} keer mee, van ${t.years[0]} tot ${t.years[t.years.length - 1]}.`));
  E.forEach(e => {
    const r = [...e.ranking].sort((a, b) => b.total - a.total);
    if (r[1]) { const d = r[0].total - r[1].total;
      F.push(d === 0 ? `In <a href="#/editie/${e.year}">${e.year}</a> eindigden ${esc(r[0].name)} en ${esc(r[1].name)} gelijk bovenaan.`
        : `In <a href="#/editie/${e.year}">${e.year}</a> won ${esc(r[0].name)} met ${d} ${d === 1 ? 'punt' : 'punten'} voorsprong op ${esc(r[1].name)}.`); }
  });
  return F;
}

/* ---------- test jezelf ---------- */
const QUIZ = { ok: 0, n: 0 };
const BUCKETS = [[0, 25, 'minder dan 25%'], [25, 50, '25 tot 50%'], [50, 75, '50 tot 75%'], [75, 101, '75% of meer']];
function wireQuiz(songs) {
  const pool = songs.filter(s => s.artist && s.title && songPct(s, teamsOf(s)) != null);
  const box = $('#quiz'); if (!box || !pool.length) return;
  const next = () => {
    const s = pool[Math.floor(Math.random() * pool.length)], p = songPct(s, teamsOf(s)), tm = teamsOf(s);
    box.innerHTML = `<h3 style="margin-top:0">🎧 Test jezelf</h3>
      <p class="muted small" style="margin:0">Hoeveel procent van de ploegen kende dit nummer?</p>
      <p style="font-size:20px;line-height:28px;font-weight:600;margin:8px 0 0">${esc(s.artist)} – ${esc(s.title)}</p>
      <p class="small muted">${s.year} · ${esc(s.round)}</p>
      <div class="chips" style="flex-wrap:wrap" id="qb">${BUCKETS.map((b, i) => `<button class="chip" data-b="${i}">${b[2]}</button>`).join('')}</div>
      <div id="qr"></div>`;
    $('#qb').onclick = ev => {
      const i = ev.target.closest('[data-b]')?.dataset.b; if (i == null || $('#qr').innerHTML) return;
      const right = BUCKETS.findIndex(b => p >= b[0] && p < b[1]);
      QUIZ.n++; if (+i === right) QUIZ.ok++;
      document.querySelectorAll('#qb .chip').forEach((c, j) => { c.disabled = true; c.classList.toggle('on', j === right); c.classList.toggle('wrong', j === +i && j !== right); });
      $('#qr').innerHTML = `<p style="margin:8px 0">${+i === right ? '✅ Juist!' : '❌ Mis.'} <b>${p}%</b>${s.label ? ` <span class="lbl ${esc(s.label)}">${esc(s.label)}</span>` : ''}
        <span class="small muted">· artiest ${s.okA ?? '–'}/${tm} · titel ${s.okT ?? '–'}/${tm}</span></p>
        <div class="row"><button class="btn small" id="qn">Volgende</button>
        <a class="btn ghost small" href="${listenUrl.yt(s)}" target="_blank" rel="noopener">${svg('play')}Luister</a>
        <span class="small muted">${QUIZ.ok} van ${QUIZ.n} juist</span></div>`;
      $('#qn').onclick = next;
    };
  };
  next();
}

async function viewHome() {
  const eds = await loadEditions();
  const songs = await loadSongs();
  const act = activeEdition();
  const arch = eds.filter(e => e.status === 'archief');
  const last = arch[0];
  const teams = allTeams(eds);
  // kerncijfers
  let rec = null;
  arch.forEach(e => (e.ranking || []).forEach(t => { const p = pct(t.total, e.maxPoints); if (p != null && (!rec || p > rec.p)) rec = { p, t, e }; }));
  const topArt = artistIndex(songs).sort((a, b) => b.songs.length - a.songs.length)[0];
  // mijn ploeg
  const myKey = MY.get(), my = myKey && teams.find(t => t.key === myKey);
  let myLast = null;
  if (my) for (const e of arch) { const t = (e.ranking || []).filter(x => x.key === my.key).sort((a, b) => a.rank - b.rank)[0]; if (t) { myLast = { e, t }; break; } }
  const facts = weetjes(eds, songs, teams);
  let fi = facts.length ? (Math.floor(Date.now() / 864e5) * 7919) % facts.length : 0;
  app.innerHTML = `
    ${S.user ? `<h1>Hallo ${esc(S.user.displayName?.split(' ')[0] || '')} 👋</h1>` : `<h1>KIPZ-archief</h1>
    <p class="muted">Alle uitslagen, ploegen en nummers van de KIPZ-muziekquiz sinds 2017.</p>`}
    ${!NEXT_ON ? '' : act ? `<div class="card" style="border-color:var(--red)">
      <span class="pill red">volgende editie</span>
      <div class="year" style="margin-top:.4rem">${act.year}</div>
      <div class="title">${esc(act.title)}</div>
      <p class="muted">${esc(fmtDate(act.date) || 'datum nog te bepalen')}${act.venue ? ' · ' + esc(act.venue) : ''}</p>
      <a class="btn small" href="#/inschrijvingen">Ploegen</a></div>`
      : `<div class="card"><p>Er is nog geen nieuwe editie aangemaakt.</p>${isAdmin() ? '<a class="btn small" href="#/beheer">Maak editie aan</a>' : ''}</div>`}
    <div class="stats">
      <a class="stat" href="#/archief"><b>${arch.length}</b>edities</a>
      <a class="stat" href="#/nummers"><b>${songs.length}</b>nummers</a>
      <a class="stat" href="#/ploegen"><b>${teams.length}</b>ploegen</a>
      ${rec ? `<a class="stat" href="#/editie/${rec.e.year}"><b>${fmtPct(rec.p)}</b>record: ${esc(rec.t.name)}, ${rec.e.year}</a>` : ''}
      ${topArt ? `<a class="stat" href="#/artiest/${encodeURIComponent(topArt.key)}"><b>${esc(topArt.name)}</b>meest gevraagd, ${topArt.songs.length}×</a>` : ''}
    </div>
    ${arch.length ? `<div class="card" id="myteam" style="margin-bottom:12px">${my ? `
      <div class="row" style="justify-content:space-between"><span class="small muted">⭐ Mijn ploeg</span><button class="btn ghost small" id="myclear">Andere ploeg</button></div>
      <a href="#/ploeg/${encodeURIComponent(my.key)}" class="title" style="display:block;text-decoration:none;margin:4px 0 8px">${esc(my.name)}</a>
      ${myLast ? `<p style="margin:0 0 8px">Laatst: <a href="#/editie/${myLast.e.year}">${myLast.e.year}</a> · ${ord(myLast.t.rank)} van ${myLast.e.teams ?? '?'} · ${fmtPct(pct(myLast.t.total, myLast.e.maxPoints))}</p>` : ''}
      <p class="small muted" style="margin:0">${my.years.length} deelnames · beste plaats ${my.bestRank ?? '?'} · ${my.wins ? '🏆 ' + my.wins + ' · ' : ''}beste ${fmtPct(my.best)}</p>`
      : `<span class="small muted">⭐ Mijn ploeg</span>
      <p style="margin:4px 0 8px">Volg je ploeg: dan zie je hier haar resultaten en wordt ze gemarkeerd in elk klassement. Dit wordt enkel in deze browser bewaard.</p>
      <input id="mypick" list="teamlist" placeholder="Zoek je ploeg" style="width:100%" autocomplete="off">
      <datalist id="teamlist">${teams.map(t => `<option value="${esc(t.name)}">`).join('')}</datalist>`}</div>` : ''}
    ${facts.length ? `<div class="card" style="margin-bottom:12px"><div class="row" style="justify-content:space-between"><span class="small muted">💡 Weetje van de dag</span><button class="btn ghost small" id="wnext">Nog een</button></div>
      <p id="weetje" style="margin:8px 0 0;font-size:18px;line-height:26px"></p></div>` : ''}
    ${songs.length ? `<div class="card" id="quiz" style="margin-bottom:12px"></div>` : ''}
    ${last ? `<h2>Laatste editie</h2><a class="card" href="#/editie/${last.year}">
      <div class="year">${last.year}</div><div class="title">${esc(last.title)}</div>
      <p>🏆 ${esc(last.winner)} · ${last.winScore}/${last.maxPoints}</p></a>`
      : (isAdmin() ? `<div class="card"><p>Het archief is nog leeg.</p><a class="btn small" href="#/beheer">Archief importeren</a></div>` : '')}`;
  if (facts.length) {
    const showW = () => { $('#weetje').innerHTML = facts[fi]; };
    $('#wnext').onclick = () => { fi = (fi + 1 + Math.floor(Math.random() * (facts.length - 1))) % facts.length; showW(); };
    showW();
  }
  if ($('#myclear')) $('#myclear').onclick = () => { MY.set(null); viewHome(); };
  if ($('#mypick')) $('#mypick').onchange = ev => {
    const t = teams.find(x => x.name === ev.target.value || [...x.names].includes(ev.target.value));
    if (t) { MY.set(t.key); toast(`${t.name} is nu je ploeg`); viewHome(); }
  };
  wireQuiz(songs);
}

/* ---------- hall of fame en records ---------- */
function records(eds, teams) {
  const E = eds.filter(e => e.status === 'archief' && e.ranking?.length).sort((a, b) => a.year - b.year);
  const tl = t => `<a href="#/ploeg/${encodeURIComponent(t.key)}">${esc(t.name)}</a>`;
  const el = e => `<a href="#/editie/${e.year}">${e.year}</a>`;
  const out = [];
  let best = null, lowWin = null;
  E.forEach(e => e.ranking.forEach(t => { const p = pct(t.total, e.maxPoints); if (p == null) return;
    if (!best || p > best.p) best = { p, t, e };
    if (t.rank === 1 && (!lowWin || p < lowWin.p)) lowWin = { p, t, e }; }));
  if (best) out.push(['Hoogste score ooit', `${tl(best.t)} in ${el(best.e)}, ${best.t.total}/${best.e.maxPoints}`, fmtPct(best.p)]);
  if (lowWin) out.push(['Laagste winnende score', `${tl(lowWin.t)} in ${el(lowWin.e)}, ${lowWin.t.total}/${lowWin.e.maxPoints}`, fmtPct(lowWin.p)]);
  const M = E.map(e => { const r = [...e.ranking].sort((a, b) => b.total - a.total); return r[1] && { e, w: r[0], s: r[1], d: r[0].total - r[1].total }; }).filter(Boolean);
  if (M.length) {
    const big = M.reduce((a, b) => b.d > a.d ? b : a), small = M.reduce((a, b) => b.d < a.d ? b : a);
    out.push(['Grootste voorsprong', `${tl(big.w)} op ${tl(big.s)} in ${el(big.e)}`, `+${big.d}`]);
    out.push(['Spannendste finale', `${tl(small.w)} en ${tl(small.s)} in ${el(small.e)}`, small.d ? `+${small.d}` : 'gelijk']);
  }
  // grootste stijger tussen twee opeenvolgende deelnames
  const per = {};
  E.forEach(e => e.ranking.forEach(t => { const k = t.key; per[k] ||= {}; if (!per[k][e.year] || t.rank < per[k][e.year].rank) per[k][e.year] = { ...t, year: e.year }; }));
  let up = null;
  Object.values(per).forEach(ys => { const l = Object.values(ys).sort((a, b) => a.year - b.year);
    for (let i = 1; i < l.length; i++) { const d = l[i - 1].rank - l[i].rank; if (!up || d > up.d) up = { d, a: l[i - 1], b: l[i] }; } });
  if (up) out.push(['Grootste stijger', `${tl(up.b)}: van ${ord(up.a.rank)} in ${up.a.year} naar ${ord(up.b.rank)} in ${up.b.year}`, `+${up.d}`]);
  const most = E.reduce((a, b) => (b.teams || 0) > (a.teams || 0) ? b : a, E[0]);
  if (most) out.push(['Meeste ploegen', `in ${el(most)}, ${esc(most.title)}`, String(most.teams)]);
  const loyal = teams.filter(t => !t.podium).sort((a, b) => b.years.length - a.years.length)[0];
  if (loyal) out.push(['Trouwste ploeg zonder podium', `${tl(loyal)}, beste plaats ${loyal.bestRank}`, loyal.years.length + '×']);
  return `<div class="list">${out.map(([h, sup, v]) => `<div class="li two"><span class="body"><span class="hl" style="display:block">${h}</span>
    <span class="sup" style="display:block;white-space:normal">${sup}</span></span><span class="trail"><b>${v}</b></span></div>`).join('')}</div>`;
}

function hofTab(teams, by) {
  const S_ = { wins: (a, b) => b.wins - a.wins || b.podium - a.podium || (b.best || 0) - (a.best || 0),
    podium: (a, b) => b.podium - a.podium || b.wins - a.wins || a.bestRank - b.bestRank,
    played: (a, b) => b.years.length - a.years.length || a.bestRank - b.bestRank,
    best: (a, b) => (b.best || 0) - (a.best || 0) };
  const f = { wins: t => t.wins, podium: t => t.podium, played: () => true, best: t => t.best != null }[by];
  const r = teams.filter(f).sort(S_[by]).slice(0, 20);
  const val = t => ({ wins: `🏆 ${t.wins}`, podium: `${t.podium}×`, played: `${t.years.length}×`, best: fmtPct(t.best) }[by]);
  return both(`<div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Ploeg</th><th class="num">🏆</th><th class="num">Podium</th><th class="num">Deelnames</th><th class="num">Beste plaats</th><th class="num">Beste %</th><th>Jaren</th></tr></thead>
    <tbody>${r.map((t, i) => `<tr><td class="num">${i + 1}</td><td><a href="#/ploeg/${encodeURIComponent(t.key)}">${esc(t.name)}</a></td>
      <td class="num medal">${t.wins || ''}</td><td class="num">${t.podium || ''}</td><td class="num">${t.years.length}</td><td class="num">${t.bestRank ?? ''}</td>
      <td class="num">${fmtPct(t.best)}</td><td class="small muted" style="white-space:normal">${t.years.join(', ')}</td></tr>`).join('')}</tbody></table></div>`,
  `<div class="list">${r.map((t, i) => `<a class="li two" href="#/ploeg/${encodeURIComponent(t.key)}">
    <span class="lead">${i + 1}</span>
    <span class="body"><span class="hl" style="display:block">${esc(t.name)}</span>
      <span class="sup" style="display:block">${t.wins ? '🏆 ' + t.wins + ' · ' : ''}${t.podium}× podium · ${t.years.length} deelnames</span></span>
    <span class="trail"><b>${val(t)}</b></span></a>`).join('')}</div>`);
}

async function viewArchief() {
  const eds = (await loadEditions()).filter(e => e.status === 'archief');
  const teams = allTeams(eds);
  const note = e => e.rounds?.length || !e.hasRanking ? '' : 'enkel eindstand + nummers';
  const HT = { wins: 'Overwinningen', podium: 'Podiums', played: 'Deelnames', best: 'Beste %', rec: 'Records' };
  app.innerHTML = `<h1>Archief</h1>
    ${both(`<div class="grid">${eds.map(e => `<a class="card" href="#/editie/${e.year}">
      <div class="year">${e.year}</div><div class="title">${esc(e.title)}</div>
      <p class="small muted" style="margin:4px 0 8px">${esc(fmtDate(e.date))} · ${esc(e.venue || '')} · ${e.teams || '?'} ploegen</p>
      <p style="margin:0">🏆 ${esc(e.winner)} <span class="muted">${e.winScore ?? ''}${e.maxPoints ? '/' + e.maxPoints : ''}</span></p>
      ${note(e) ? `<span class="pill" style="margin-top:8px">${note(e)}</span>` : ''}</a>`).join('')}</div>`,
    `<div class="list">${eds.map(e => `<a class="li two" href="#/editie/${e.year}">
      <span class="lead yr">${e.year}</span>
      <span class="body"><span class="hl" style="display:block;font-weight:800;color:var(--primary)">${esc(e.title)}</span>
        <span class="sup" style="display:block">🏆 ${esc(e.winner)} · ${e.winScore ?? ''}${e.maxPoints ? '/' + e.maxPoints : ''}</span></span>
      <span class="trail">${e.teams || '?'}<br>ploegen</span></a>`).join('')}</div>`)}
    <h2>Hall of Fame</h2>
    <p class="muted small">De beste en trouwste ploegen sinds 2017. Gekoppelde ploegen tellen als één.</p>
    <div class="chips" id="hoft">${Object.entries(HT).map(([k, l]) => `<button class="chip" data-h="${k}">${l}</button>`).join('')}</div>
    <div id="hof"></div>`;
  const show = h => {
    document.querySelectorAll('#hoft .chip').forEach(c => c.classList.toggle('on', c.dataset.h === h));
    $('#hof').innerHTML = h === 'rec' ? records(eds, teams) : hofTab(teams, h);
  };
  $('#hoft').onclick = ev => { const h = ev.target.closest('[data-h]')?.dataset.h; if (h) show(h); };
  show('wins');
}

async function viewEditie(year) {
  const eds = await loadEditions();
  const e = eds.find(x => String(x.year) === String(year));
  if (!e) { app.innerHTML = '<p>Editie niet gevonden.</p>'; return; }
  const songs = (await loadSongs()).filter(s => String(s.year) === String(year));
  const R = e.ranking || [], rounds = e.rounds || [];
  const avg = R.length ? R.reduce((a, t) => a + t.total, 0) / R.length : null;
  app.innerHTML = `${backLink('#/archief', 'Archief')}
    <h1>${e.year} · ${esc(e.title)}</h1>
    <p class="muted small">${esc(fmtDate(e.date))} · ${esc(e.venue || '')}${e.forum ? ` · <a href="${esc(e.forum)}" target="_blank" rel="noopener">bespreking op muziekquizzen.be</a>` : ''}</p>
    <div class="stats">
      <div class="stat"><b>${e.teams ?? '?'}</b>ploegen</div>
      <div class="stat"><b>${e.winScore ?? '?'}/${e.maxPoints ?? '?'}</b>winnaar</div>
      ${avg ? `<div class="stat"><b>${fmtPct(pct(avg, e.maxPoints))}</b>gemiddelde</div>` : ''}
      <div class="stat"><b>${songs.length}</b>vragen</div>
    </div>
    ${podium(R, e)}
    <div class="tabs" id="tabs" role="tablist">
      ${R.length ? '<button data-t="klassement" role="tab">Klassement</button>' : ''}${rounds.length ? '<button data-t="rondes" role="tab">Rondes</button>' : ''}
      <button data-t="nummers" role="tab">Nummers</button></div>
    <div id="tab"></div>`;
  const tabs = {
    klassement() {
      const mine = MY.get(), cls = t => [t.rank <= 3 ? 'podium' : '', t.key === mine ? 'mine' : ''].join(' ');
      return both(`<div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Ploeg</th><th class="num">Totaal</th><th class="num">%</th>
        ${rounds.map(r => `<th class="num" title="${esc(r.name)} (max ${r.max ?? '?'})">${esc(shortRound(r.name))}</th>`).join('')}</tr></thead>
        <tbody>${R.map(t => `<tr class="${cls(t)}"><td class="num">${t.rank}</td>
          <td><a href="#/ploeg/${encodeURIComponent(t.key)}">${esc(t.name)}</a></td>
          <td class="num"><b>${t.total}</b></td><td class="num">${fmtPct(pct(t.total, e.maxPoints))}</td>
          ${(t.scores || []).map(s => `<td class="num">${s ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
      `<div class="list">${R.map(t => `<a class="li ${cls(t)}" href="#/ploeg/${encodeURIComponent(t.key)}">
          <span class="lead">${t.rank}</span>
          <span class="body"><span class="hl wrap" style="display:block">${esc(t.name)}</span></span>
          <span class="trail"><b>${t.total}</b>${fmtPct(pct(t.total, e.maxPoints))}</span></a>`).join('')}</div>`);
    },
    rondes() {
      const rows = rounds.map((r, i) => {
        const v = R.map(t => t.scores?.[i]).filter(x => typeof x === 'number');
        const a = v.reduce((x, y) => x + y, 0) / (v.length || 1);
        const mx = Math.max(...v);
        return { name: r.name, max: r.max, avg: a, p: pct(a, r.max), min: Math.min(...v), mx, best: R.filter(t => t.scores?.[i] === mx) };
      });
      const best = r => r.best.slice(0, 2).map(t => `<a href="#/ploeg/${encodeURIComponent(t.key)}">${esc(t.name)}</a>`).join(', ') + (r.best.length > 2 ? ` en ${r.best.length - 2} andere` : '');
      return both(`<div class="tablewrap"><table><thead><tr><th>Ronde</th><th class="num">Max</th><th class="num">Gem.</th><th class="num">%</th><th></th><th class="num">Laagste</th><th class="num">Hoogste</th><th>Beste ploeg</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="num">${r.max ?? ''}</td><td class="num">${r.avg.toFixed(1)}</td>
          <td class="num">${fmtPct(r.p)}</td><td><div class="bar"><i style="width:${r.p || 0}%"></i></div></td>
          <td class="num">${r.min}</td><td class="num">${r.mx}</td><td class="best">${best(r)}</td></tr>`).join('')}</tbody></table></div>`,
      `<div class="list">${rows.map(r => `<div class="li two">
          <span class="body"><span class="hl" style="display:block">${esc(r.name)}</span>
            <span class="sup" style="display:block">gem. ${r.avg.toFixed(1)}/${r.max ?? '?'} · laagste ${r.min} · hoogste ${r.mx}</span>
            <span class="sup best" style="display:block">🏅 ${best(r)}</span>
            <span class="bar" style="display:block;margin-top:6px"><i style="width:${r.p || 0}%"></i></span></span>
          <span class="trail"><b>${fmtPct(r.p)}</b></span></div>`).join('')}</div>`);
    },
    nummers() { return songHighlights(songs, e.teams) + songTable(songs, e.teams, false); }
  };
  const show = t => { document.querySelectorAll('#tabs button').forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); }); $('#tab').innerHTML = tabs[t](); };
  $('#tabs').onclick = ev => ev.target.dataset.t && show(ev.target.dataset.t);
  show(R.length ? 'klassement' : 'nummers');
}
// podium: 2 - 1 - 3
function podium(R, e) {
  const top = R.filter(t => t.rank <= 3).slice(0, 3);
  if (top.length < 3) return '';
  return `<div class="podiumviz">${[top[1], top[0], top[2]].map(t => `<a class="pod p${t.rank}" href="#/ploeg/${encodeURIComponent(t.key)}">
    <span class="pname">${t.rank === 1 ? '🏆 ' : ''}${esc(t.name)}</span>
    <span class="pscore">${t.total} · ${fmtPct(pct(t.total, e.maxPoints))}</span>
    <span class="block">${t.rank}</span></a>`).join('')}</div>`;
}

// niveauverdeling, zaalsolo's en weggevers van één editie
function songHighlights(songs, teams) {
  const LV = ['weggever', 'makkelijk', 'gemiddeld', 'moeilijk', 'kraker'];
  const withP = songs.map(s => ({ s, p: songPct(s, teams) })).filter(x => x.p != null);
  if (!withP.length) return '';
  const cnt = LV.map(l => [l, songs.filter(s => s.label === l).length]).filter(x => x[1]);
  const none = songs.length - cnt.reduce((a, x) => a + x[1], 0);
  const mini = (xs, more) => `<div class="list">${xs.map(({ s, p }) => `<button class="li two" data-song="${SONGREG.push({ ...s, teams }) - 1}">
      <span class="body"><span class="hl" style="display:block">${esc(s.artist)}${s.artist && s.title ? ' – ' : ''}${esc(s.title)}</span>
        <span class="sup" style="display:block">${[esc(s.round), s.okA != null ? 'artiest ' + s.okA : '', s.okT != null ? 'titel ' + s.okT : ''].filter(Boolean).join(' · ')}</span></span>
      <span class="trail"><b>${p}%</b></span></button>`).join('')}${more ? `<div class="li"><span class="sup">en nog ${more} andere</span></div>` : ''}</div>`;
  const solo = [...withP].sort((a, b) => a.p - b.p).slice(0, 5);
  const full = withP.filter(x => x.p === 100);
  const easy = full.length ? full.slice(0, 6) : [...withP].sort((a, b) => b.p - a.p).slice(0, 5);
  return `<h3 style="margin-top:4px">Niveaus</h3>
    <div class="stack" role="img" aria-label="${cnt.map(([l, n]) => n + ' ' + l).join(', ')}">${cnt.map(([l, n]) => `<i class="${l}" style="flex:${n}"></i>`).join('')}${none ? `<i style="flex:${none}"></i>` : ''}</div>
    <div class="chips" style="flex-wrap:wrap">${cnt.map(([l, n]) => `<span class="lbl ${l}">${n} ${l}</span>`).join('')}${none ? `<span class="small muted">${none} zonder telling</span>` : ''}</div>
    <div class="duo">
      <div><h3>Zaalsolo's: (bijna) niemand wist het</h3>${mini(solo)}</div>
      <div><h3>${full.length ? 'Iedereen wist het' : 'Het best gekend'}</h3>${mini(easy, full.length > 6 ? full.length - 6 : 0)}</div>
    </div>
    <h3 style="margin-top:24px">Alle nummers</h3>`;
}

const shortRound = n => { const m = String(n).match(/^(?:R|T)?\s*(\d+)/i); return /tafel|^T\d/i.test(n) ? 'T' + (n.match(/\d/)?.[0] || '') : (m ? 'R' + m[1] : String(n).slice(0, 6)); };

async function viewPloeg(k) {
  const eds = await loadEditions();
  k = canon(k);
  const rows = [];
  for (const e of eds) {
    const ts = (e.ranking || []).filter(x => x.key === k);
    ts.forEach(t => rows.push({ e, t }));
    if (!ts.length && !e.ranking?.length && (e.winnerKey === k)) rows.push({ e, t: { name: e.winner, rank: 1, total: e.winScore } });
  }
  const name = rows[0]?.t.name || k;
  const seenK = new Set([key(name)]);
  const others = rows.map(r => r.t.name).filter(n => !seenK.has(key(n)) && seenK.add(key(n)));
  // namen per eigen key, voor de lijst met koppelingen
  const nameOf = {};
  eds.forEach(e => (e.ranking || []).forEach(t => { nameOf[t.ownKey] ||= { name: t.name, years: [] }; nameOf[t.ownKey].years.push(e.year); }));
  const linked = Object.keys(S.links || {}).filter(f => canon(f) === k);
  const isMine = MY.get() === k;
  app.innerHTML = `${backLink('#/ploegen', 'Alle ploegen')}<h1>${esc(name)}</h1>
    <button class="chip ${isMine ? 'on' : ''}" id="mybtn" style="margin-bottom:8px">${isMine ? 'Mijn ploeg' : '⭐ Volg als mijn ploeg'}</button>
    ${others.length ? `<p class="muted small">Ook als: ${others.map(esc).join(', ')}</p>` : ''}
    <div class="stats"><div class="stat"><b>${rows.length}</b>deelnames</div>
      <div class="stat"><b>${rows.filter(r => r.t.rank === 1).length}</b>🏆 gewonnen</div>
      <div class="stat"><b>${rows.filter(r => r.t.rank <= 3).length}</b>podium</div></div>
    ${both(`<div class="tablewrap"><table><thead><tr><th>Jaar</th><th>Editie</th><th>Naam toen</th><th class="num">Plaats</th><th class="num">Punten</th><th class="num">%</th></tr></thead>
    <tbody>${rows.map(({ e, t }) => `<tr class="${t.rank <= 3 ? 'podium' : ''}"><td><a href="#/editie/${e.year}">${e.year}</a></td><td>${esc(e.title)}</td><td>${esc(t.name)}</td>
      <td class="num">${t.rank}${e.teams ? '/' + e.teams : ''}</td><td class="num">${t.total ?? ''}</td><td class="num">${fmtPct(pct(t.total, e.maxPoints))}</td></tr>`).join('')}</tbody></table></div>`,
    `<div class="list">${rows.map(({ e, t }) => `<a class="li two ${t.rank <= 3 ? 'podium' : ''}" href="#/editie/${e.year}">
      <span class="lead yr">${e.year}</span>
      <span class="body"><span class="hl" style="display:block">${esc(e.title)}</span>
        <span class="sup" style="display:block">${key(t.name) !== key(name) ? 'als ' + esc(t.name) + ' · ' : ''}${t.total ?? ''} punten · ${fmtPct(pct(t.total, e.maxPoints))}</span></span>
      <span class="trail"><b>${t.rank}</b>van ${e.teams ?? '?'}</span></a>`).join('')}</div>`)}
    ${linked.length ? `<h2>Gekoppeld</h2>
      <p class="muted small">Deze ploegen tellen mee als ${esc(name)}.</p>
      <div class="list">${linked.map(f => `<div class="li two"><span class="body"><span class="hl" style="display:block">${esc(nameOf[f]?.name || f)}</span>
        <span class="sup" style="display:block">${(nameOf[f]?.years || []).sort().join(', ')}</span></span>
        ${isMember() ? `<button class="btn ghost small" data-unlink="${esc(f)}">Ontkoppelen</button>` : ''}</div>`).join('')}</div>` : ''}
    ${isMember() ? `<p class="muted small" style="margin-top:16px">Is dit dezelfde ploeg als een andere (doorstart of andere naam)? Koppel ze via <a href="#/ploegen">Ploegen</a>.</p>` : ''}`;
  $('#mybtn').onclick = () => { MY.set(isMine ? null : k); toast(isMine ? 'Niet meer gevolgd' : `${name} is nu je ploeg`); viewPloeg(k); };
  app.onclick = async ev => {
    const f = ev.target.dataset?.unlink; if (!f || !isMember()) return;
    if (!confirm(`${nameOf[f]?.name || f} ontkoppelen?`)) return;
    await deleteDoc(doc(db, 'teamLinks', f)); S.editions = null; toast('Ontkoppeld'); app.onclick = null; viewPloeg(f);
  };
  unsub.push(() => { app.onclick = null; });
}

async function viewAllePloegen() {
  const eds = await loadEditions();
  const all = allTeams(eds);
  const sel = new Set();
  const member = isMember();
  const SORTS = { n: 'meeste deelnames', last: 'laatst meegedaan', rank: 'beste plaats', name: 'naam' };
  app.innerHTML = `<h1>Ploegen</h1>
    <p class="muted">Alle ${all.length} ploegen die ooit meededen aan KIPZ, sinds 2017.${member ? ' Is een ploeg een doorstart van een andere, of staat ze er onder een andere naam? Vink ze aan en koppel ze: dan tellen ze als één ploeg in de Hall of Fame en op het ploegprofiel.' : ''}</p>
    ${searchBar('q', 'Zoek ploeg')}
    <div class="chips"><select class="chip" id="sort" aria-label="Sorteren">${Object.entries(SORTS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
    <div class="card" id="bar" hidden style="position:sticky;top:calc(var(--appbar-h) + 8px);z-index:12;margin:8px 0;border-color:var(--accent)"></div>
    <p class="small muted" id="cnt"></p><div id="res"></div>`;
  const norm = v => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const span = ys => ys.length > 1 ? `${ys[0]}–${ys[ys.length - 1]}` : String(ys[0]);
  const render = () => {
    const q = norm($('#q').value.trim()), so = $('#sort').value;
    let r = all.filter(t => !q || [...t.names].some(n => norm(n).includes(q)));
    const cmp = { n: (a, b) => b.years.length - a.years.length || b.last - a.last, name: (a, b) => a.name.localeCompare(b.name, 'nl'),
      last: (a, b) => b.last - a.last || b.years.length - a.years.length, rank: (a, b) => a.bestRank - b.bestRank || b.years.length - a.years.length }[so];
    r.sort(cmp);
    $('#cnt').textContent = `${r.length} ploegen`;
    if (!r.length) { $('#res').innerHTML = '<p class="muted">Geen ploegen gevonden.</p>'; return; }
    const box = t => `<input type="checkbox" data-k="${esc(t.key)}" ${sel.has(t.key) ? 'checked' : ''} aria-label="${esc(t.name)} selecteren">`;
    $('#res').innerHTML = both(`<div class="tablewrap"><table><thead><tr>${member ? '<th></th>' : ''}<th>Ploeg</th><th class="num">Deelnames</th><th>Jaren</th><th class="num">Beste plaats</th><th class="num">🏆</th><th class="num">Podium</th><th class="num">Beste %</th></tr></thead>
      <tbody>${r.map(t => { const other = [...t.names].filter(n => n !== t.name); return `<tr>
        ${member ? `<td>${box(t)}</td>` : ''}
        <td style="white-space:normal"><a href="#/ploeg/${encodeURIComponent(t.key)}">${esc(t.name)}</a>${other.length ? `<br><span class="small muted">ook: ${other.map(esc).join(', ')}</span>` : ''}</td>
        <td class="num">${t.years.length}</td><td class="small muted">${t.years.join(', ')}</td><td class="num">${t.bestRank ?? ''}</td>
        <td class="num medal">${t.wins || ''}</td><td class="num">${t.podium || ''}</td><td class="num">${fmtPct(t.best)}</td></tr>`; }).join('')}</tbody></table></div>`,
    `<div class="list">${r.map(t => `<div class="li two" style="padding:0;gap:0">
        ${member ? `<label class="pick" style="margin:0 0 0 4px">${box(t)}</label>` : ''}
        <a class="li two" style="flex:1;border:0;min-width:0;${member ? 'padding-left:4px' : ''}" href="#/ploeg/${encodeURIComponent(t.key)}">
          <span class="body"><span class="hl" style="display:block">${esc(t.name)}</span>
            <span class="sup" style="display:block">${t.years.length}× · ${span(t.years)} · beste plaats ${t.bestRank ?? '?'}</span></span>
          <span class="trail medal">${t.wins ? '🏆 ' + t.wins : ''}</span></a></div>`).join('')}</div>`);
  };
  const bar = () => {
    const picked = all.filter(t => sel.has(t.key)).sort((a, b) => b.last - a.last);
    $('#bar').hidden = !picked.length;
    if (!picked.length) return;
    $('#bar').innerHTML = picked.length < 2 ? `<div class="row"><span>Vink nog een ploeg aan om te koppelen.</span> <button class="btn ghost small" id="clr">Wissen</button></div>`
      : `<div class="row"><b>${picked.length} ploegen koppelen.</b> Hoofdnaam:
        <select id="main" style="max-width:100%">${picked.map(t => `<option value="${esc(t.key)}">${esc(t.name)} (${t.years.join(', ')})</option>`).join('')}</select>
        <button class="btn small" id="link">Koppelen</button><button class="btn ghost small" id="clr">Wissen</button></div>`;
  };
  wireSearch('q', render); $('#sort').onchange = render;
  // vinkjes staan zowel in de tabel als in de lijst: hou ze gelijk
  $('#res').onchange = ev => { const k = ev.target.dataset.k; if (!k) return; ev.target.checked ? sel.add(k) : sel.delete(k);
    document.querySelectorAll(`#res input[data-k="${CSS.escape(k)}"]`).forEach(c => c.checked = ev.target.checked); bar(); };
  $('#bar').onclick = async ev => {
    if (ev.target.id === 'clr') { sel.clear(); render(); bar(); }
    if (ev.target.id !== 'link') return;
    const main = $('#main').value, picked = all.filter(t => sel.has(t.key));
    const others = picked.filter(t => t.key !== main);
    const mainYears = new Set(picked.find(t => t.key === main).years);
    const clash = others.flatMap(t => t.years.filter(y => mainYears.has(y)).map(y => `${t.name} (${y})`));
    if (clash.length && !confirm(`Let op: deze ploegen speelden in hetzelfde jaar mee: ${clash.join(', ')}. Toch koppelen?`)) return;
    ev.target.disabled = true;
    const b = writeBatch(db);
    others.forEach(t => b.set(doc(db, 'teamLinks', t.key), { to: main, by: S.scorerName, at: serverTimestamp() }));
    await b.commit();
    toast(`${others.length + 1} ploegen gekoppeld`);
    S.editions = null;
    location.hash = '#/ploeg/' + encodeURIComponent(main);
  };
  render();
}

/* ---------- nummers: tabel/lijst, detailblad, artiesten ---------- */
const artistKey = a => key(a).replace(/^the /, '');
const listenUrl = {
  yt: s => 'https://www.youtube.com/results?search_query=' + encodeURIComponent([s.artist, s.title].filter(Boolean).join(' ')),
  sp: s => 'https://open.spotify.com/search/' + encodeURIComponent([s.artist, s.title].filter(Boolean).join(' '))
};
const teamsOf = s => S.editions?.find(e => String(e.year) === String(s.year))?.teams;
const SONGREG = [];  // nummers op het huidige scherm, voor het detailblad

function songTable(songs, teams, withYear, opts = {}) {
  const tOf = s => teams ?? teamsOf(s);
  const lbl = s => s.label ? `<span class="lbl ${esc(s.label)}">${esc(s.label)}</span>` : '';
  const pc = s => { const v = songPct(s, tOf(s)); return v != null ? v + '%' : ''; };
  if (!songs.length) return '<p class="muted">Geen nummers gevonden.</p>';
  const ids = songs.map(s => SONGREG.push({ ...s, teams: tOf(s) }) - 1);
  const artistCell = s => s.artist ? `<a href="#/artiest/${encodeURIComponent(artistKey(s.artist))}">${esc(s.artist)}</a>` : '';
  const listen = s => `<a class="icbtn" href="${listenUrl.yt(s)}" target="_blank" rel="noopener" title="Zoek op YouTube" aria-label="Zoek op YouTube">${svg('play')}</a><a class="icbtn" href="${listenUrl.sp(s)}" target="_blank" rel="noopener" title="Zoek op Spotify" aria-label="Zoek op Spotify">${svg('headphones')}</a>`;
  return both(`<div class="tablewrap"><table><thead><tr>${opts.rank ? '<th class="num">#</th>' : ''}${withYear ? '<th>Jaar</th>' : ''}<th>Ronde</th><th>Uitvoerder</th><th>Titel</th>
    <th class="num">Artiest juist</th><th class="num">Titel juist</th><th class="num">%</th><th>Niveau</th><th>Luisteren</th></tr></thead>
    <tbody>${songs.map((s, i) => `<tr class="click" data-song="${ids[i]}">${opts.rank ? `<td class="num">${i + 1}</td>` : ''}${withYear ? `<td><a href="#/editie/${s.year}">${s.year}</a></td>` : ''}<td class="small">${esc(s.round)}${s.sub ? ' · <span class="muted">' + esc(s.sub) + '</span>' : ''}</td>
      <td>${artistCell(s)}</td><td>${esc(s.title)}</td><td class="num">${s.okA ?? ''}</td><td class="num">${s.okT ?? ''}</td>
      <td class="num">${pc(s)}</td><td>${lbl(s)}</td><td class="listen">${listen(s)}</td></tr>`).join('')}</tbody></table></div>`,
  `<div class="list">${songs.map((s, i) => `<button class="li two" data-song="${ids[i]}">
      ${opts.rank ? `<span class="lead">${i + 1}</span>` : ''}
      <span class="body"><span class="hl" style="display:block">${esc(s.artist)}${s.artist && s.title ? ' – ' : ''}${esc(s.title)}</span>
        <span class="sup" style="display:block">${withYear ? s.year + ' · ' : ''}${esc(s.round)}${s.sub ? ' · ' + esc(s.sub) : ''}</span>
        <span class="sup" style="display:block">${s.okA != null ? 'artiest ' + s.okA : ''}${s.okA != null && s.okT != null ? ' · ' : ''}${s.okT != null ? 'titel ' + s.okT : ''}</span></span>
      <span class="trail"><b>${pc(s)}</b>${lbl(s)}</span></button>`).join('')}</div>`);
}

// detailblad (M3 bottom sheet op gsm, dialoog op brede schermen)
function openSong(s) {
  let d = $('#sheet');
  if (!d) {
    d = document.createElement('dialog'); d.id = 'sheet'; d.className = 'sheet'; document.body.append(d);
    d.addEventListener('click', ev => { if (ev.target === d || ev.target.closest('a,[data-close]')) d.close(); });
  }
  const p = songPct(s, s.teams);
  d.innerHTML = `<div class="handle"></div><div class="in">
    <p class="small muted" style="margin:0 0 4px"><a href="#/editie/${s.year}">${s.year}</a> · ${esc(s.round)}${s.sub ? ' · ' + esc(s.sub) : ''}</p>
    <h2 style="margin:0 0 4px">${esc(s.title || '?')}</h2>
    <p style="margin:0 0 16px;font-size:18px">${s.artist ? `<a href="#/artiest/${encodeURIComponent(artistKey(s.artist))}">${esc(s.artist)}</a>` : '<span class="muted">onbekende artiest</span>'}</p>
    <div class="stats">
      ${s.okA != null ? `<div class="stat"><b>${s.okA}${s.teams ? '/' + s.teams : ''}</b>artiest juist</div>` : ''}
      ${s.okT != null ? `<div class="stat"><b>${s.okT}${s.teams ? '/' + s.teams : ''}</b>titel juist</div>` : ''}
      ${p != null ? `<div class="stat"><b>${p}%</b>${esc(s.label || 'juist')}</div>` : ''}
    </div>
    <div class="row" style="margin-bottom:8px">
      <a class="btn" href="${listenUrl.yt(s)}" target="_blank" rel="noopener">${svg('play')}YouTube</a>
      <a class="btn ghost" href="${listenUrl.sp(s)}" target="_blank" rel="noopener">${svg('headphones')}Spotify</a>
    </div>
    ${s.artist ? `<p style="margin:16px 0 0"><a href="#/artiest/${encodeURIComponent(artistKey(s.artist))}">Alle vragen over ${esc(s.artist)}</a></p>` : ''}
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost small" data-close>Sluiten</button></div></div>`;
  d.showModal();
}
document.addEventListener('click', ev => {
  const r = ev.target.closest('[data-song]');
  if (!r || ev.target.closest('a,input,select')) return;
  const s = SONGREG[+r.dataset.song]; if (s) openSong(s);
});

// alle artiesten, met hun meest gebruikte schrijfwijze
function artistIndex(songs) {
  const m = new Map();
  songs.forEach(s => {
    if (!s.artist) return;
    const k = artistKey(s.artist);
    const a = m.get(k) || { key: k, spell: {}, songs: [] };
    a.spell[s.artist] = (a.spell[s.artist] || 0) + 1; a.songs.push(s); m.set(k, a);
  });
  for (const a of m.values()) {
    a.name = Object.entries(a.spell).sort((x, y) => y[1] - x[1])[0][0];
    a.years = [...new Set(a.songs.map(s => s.year))].sort();
    const ps = a.songs.map(s => songPct(s, teamsOf(s))).filter(v => v != null);
    a.avg = ps.length ? Math.round(ps.reduce((x, y) => x + y, 0) / ps.length) : null;
  }
  return [...m.values()];
}
const yearSpan = ys => ys.length > 1 ? `${ys[0]}–${ys[ys.length - 1]}` : String(ys[0] ?? '');
const artistRow = (a, lead) => `<a class="li two" href="#/artiest/${encodeURIComponent(a.key)}">
  ${lead != null ? `<span class="lead">${lead}</span>` : ''}
  <span class="body"><span class="hl" style="display:block">${esc(a.name)}</span>
    <span class="sup" style="display:block">${a.songs.length} ${a.songs.length === 1 ? 'vraag' : 'vragen'} · ${a.years.length > 1 ? a.years.length + ' edities · ' : ''}${yearSpan(a.years)}</span></span>
  <span class="trail">${a.avg != null ? `<b>${a.avg}%</b>gemiddeld` : ''}</span></a>`;

async function viewNummers(tab) {
  await loadEditions();
  const all = await loadSongs();
  const LV = ['weggever', 'makkelijk', 'gemiddeld', 'moeilijk', 'kraker'];
  const years = [...new Set(all.map(s => s.year))].sort((a, b) => b - a);
  const SORTS = { nieuw: 'nieuwste eerst', oud: 'oudste eerst', hoog: '% hoog naar laag', laag: '% laag naar hoog', artiest: 'artiest A–Z' };
  let lvl = '', top = 'moeilijk';
  app.innerHTML = `<h1>Nummers</h1>
    <div class="tabs" id="tabs" role="tablist"><button data-t="zoeken" role="tab">Zoeken</button><button data-t="top" role="tab">Top 20</button></div>
    <div id="pane-zoeken">
      <p class="muted">Alle ${all.length} vragen uit ${years.length} edities. Zoek op artiest, titel of ronde, bijvoorbeeld om te checken of iets al gevraagd is.</p>
      ${searchBar('q', 'Zoek artiest, titel of ronde')}
      <div class="chips">
        <select class="chip" id="fy" aria-label="Jaar"><option value="">alle jaren</option>${years.map(y => `<option>${y}</option>`).join('')}</select>
        <select class="chip" id="fr" aria-label="Ronde" hidden></select>
        <select class="chip" id="fs" aria-label="Sorteren">${Object.entries(SORTS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      </div>
      <div class="chips" id="lvl">${LV.map(l => `<button class="chip" data-l="${l}">${l}</button>`).join('')}</div>
      <div id="arts"></div>
      <p class="small muted" id="cnt"></p><div id="res"></div>
    </div>
    <div id="pane-top" hidden>
      <div class="chips" id="topc">
        <button class="chip" data-v="moeilijk">moeilijkste nummers</button>
        <button class="chip" data-v="makkelijk">makkelijkste nummers</button>
        <button class="chip" data-v="artiesten">meest gevraagde artiesten</button>
      </div>
      <p class="small muted" id="topnote"></p><div id="topres"></div>
    </div>`;
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const arts = artistIndex(all);
  const run = () => {
    const q = norm($('#q').value.trim()), fy = $('#fy').value, fr = $('#fr').value, fs = $('#fs').value;
    let r = all.filter(s => (!lvl || s.label === lvl) && (!fy || String(s.year) === fy) && (!fr || s.round === fr)
      && (!q || norm(`${s.artist} ${s.title} ${s.round} ${s.sub}`).includes(q)));
    const P = s => songPct(s, teamsOf(s)) ?? -1;
    const cmp = { nieuw: (a, b) => b.year - a.year, oud: (a, b) => a.year - b.year, hoog: (a, b) => P(b) - P(a), laag: (a, b) => (P(a) < 0) - (P(b) < 0) || P(a) - P(b),
      artiest: (a, b) => (!a.artist) - (!b.artist) || a.artist.localeCompare(b.artist, 'nl') }[fs];
    r.sort(cmp);
    // artiesten die passen bij de zoekterm
    const hits = q.length > 1 ? arts.filter(a => norm(a.name).includes(q)).sort((a, b) => b.songs.length - a.songs.length).slice(0, 8) : [];
    $('#arts').innerHTML = hits.length ? `<div class="chips">${hits.map(a => `<a class="chip" href="#/artiest/${encodeURIComponent(a.key)}">${esc(a.name)} · ${a.songs.length}</a>`).join('')}</div>` : '';
    $('#cnt').textContent = `${r.length} resultaten${r.length > 300 ? ' (eerste 300 getoond)' : ''}`;
    SONGREG.length = 0;
    $('#res').innerHTML = songTable(r.slice(0, 300), null, !fy);
  };
  $('#fy').onchange = () => {
    const fy = $('#fy').value, rs = [...new Set(all.filter(s => String(s.year) === fy).map(s => s.round))];
    $('#fr').hidden = !fy;
    $('#fr').innerHTML = `<option value="">alle rondes</option>${rs.map(r => `<option>${esc(r)}</option>`).join('')}`;
    run();
  };
  $('#fr').onchange = run; $('#fs').onchange = run;
  $('#lvl').onclick = ev => { const l = ev.target.closest('.chip')?.dataset.l; if (!l) return; lvl = lvl === l ? '' : l;
    document.querySelectorAll('#lvl .chip').forEach(c => c.classList.toggle('on', c.dataset.l === lvl)); run(); };
  wireSearch('q', run);
  const showTop = () => {
    document.querySelectorAll('#topc .chip').forEach(c => c.classList.toggle('on', c.dataset.v === top));
    SONGREG.length = 0;
    if (top === 'artiesten') {
      const a = arts.filter(x => x.songs.length > 1).sort((x, y) => y.songs.length - x.songs.length || y.years.length - x.years.length || x.name.localeCompare(y.name, 'nl')).slice(0, 20);
      $('#topnote').textContent = 'Artiesten met de meeste vragen sinds 2017. Tik op een artiest voor al haar of zijn nummers.';
      $('#topres').innerHTML = `<div class="list">${a.map((x, i) => artistRow(x, i + 1)).join('')}</div>`;
      return;
    }
    const withP = all.map(s => ({ s, p: songPct(s, teamsOf(s)) })).filter(x => x.p != null);
    const sum = x => (x.s.okA ?? 0) + (x.s.okT ?? 0);
    withP.sort(top === 'moeilijk' ? (a, b) => a.p - b.p || sum(a) - sum(b) : (a, b) => b.p - a.p || sum(b) - sum(a));
    $('#topnote').textContent = top === 'moeilijk' ? 'De nummers die het minst herkend werden (gemiddelde van artiest en titel juist).' : 'De nummers die bijna iedereen wist.';
    $('#topres').innerHTML = songTable(withP.slice(0, 20).map(x => x.s), null, true, { rank: true });
  };
  $('#topc').onclick = ev => { const v = ev.target.closest('.chip')?.dataset.v; if (v) { top = v; showTop(); } };
  const show = t => {
    document.querySelectorAll('#tabs button').forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); });
    $('#pane-zoeken').hidden = t !== 'zoeken'; $('#pane-top').hidden = t !== 'top';
    history.replaceState(null, '', t === 'top' ? '#/nummers/top' : '#/nummers');
    t === 'top' ? showTop() : run();
  };
  $('#tabs').onclick = ev => ev.target.dataset.t && show(ev.target.dataset.t);
  show(tab === 'top' ? 'top' : 'zoeken');
}

async function viewArtiest(k) {
  await loadEditions();
  const all = await loadSongs();
  const a = artistIndex(all).find(x => x.key === k);
  // ook in samenwerkingen of met andere schrijfwijze, bv. "David Bowie & Queen"
  const also = all.filter(s => s.artist && artistKey(s.artist) !== k && (' ' + artistKey(s.artist) + ' ').includes(' ' + k + ' '));
  if (!a && !also.length) { app.innerHTML = `${backLink('#/nummers', 'Nummers')}<h1>Artiest niet gevonden</h1>`; return; }
  const name = a?.name || k;
  const songs = (a?.songs || []).slice().sort((x, y) => y.year - x.year);
  const ps = songs.map(s => songPct(s, teamsOf(s))).filter(v => v != null);
  const q = { artist: name };
  SONGREG.length = 0;
  app.innerHTML = `${backLink('#/nummers', 'Nummers')}<h1>${esc(name)}</h1>
    <p class="muted small">${songs.length ? `Gevraagd in ${yearSpan(a.years)}.` : ''} Handig om herhalingen te vermijden bij het samenstellen van de quiz.</p>
    <div class="stats">
      <div class="stat"><b>${songs.length}</b>${songs.length === 1 ? 'vraag' : 'vragen'}</div>
      <div class="stat"><b>${a?.years.length || 0}</b>edities</div>
      ${ps.length ? `<div class="stat"><b>${a.avg}%</b>gemiddeld juist</div>
      <div class="stat"><b>${Math.min(...ps)}–${Math.max(...ps)}%</b>laagste–hoogste</div>` : ''}
    </div>
    <div class="row" style="margin-bottom:16px">
      <a class="btn" href="${listenUrl.yt(q)}" target="_blank" rel="noopener">${svg('play')}YouTube</a>
      <a class="btn ghost" href="${listenUrl.sp(q)}" target="_blank" rel="noopener">${svg('headphones')}Spotify</a>
    </div>
    ${songs.length ? songTable(songs, null, true) : ''}
    ${also.length ? `<h2>Ook in</h2><p class="muted small">Samenwerkingen of namen waarin ${esc(name)} voorkomt.</p>${songTable(also.sort((x, y) => y.year - x.year), null, true)}` : ''}`;
}

async function viewPloegen() {
  const eds = await loadEditions();
  const act = activeEdition();
  if (!act) { app.innerHTML = `<h1>Ploegen</h1><div class="card">Nog geen actieve editie.${isAdmin() ? ' <a href="#/beheer">Maak er een aan</a>.' : ''}</div>`; return; }
  app.innerHTML = `<h1>Ploegen · ${esc(act.title)}</h1>
    <div class="stats" id="pst"></div>
    ${isAdmin() ? `<div class="card" style="margin-bottom:1rem"><div class="row">
      <input id="nr" type="number" min="1" placeholder="Nr" style="width:80px">
      <input id="nm" placeholder="Ploegnaam" style="flex:1;min-width:200px">
      <select id="st"><option>Betaald</option><option>Nog te betalen</option><option>Wachtlijst</option></select>
      <button class="btn small" id="add">Toevoegen</button></div></div>` : ''}
    <div id="list"></div>`;
  const col = collection(db, 'editions', String(act.year), 'teams');
  unsub.push(onSnapshot(col, snap => {
    const teams = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.nr - b.nr);
    const past = {}; eds.filter(e => e.ranking).forEach(e => e.ranking.forEach(t => (past[t.key] ||= []).push(e.year)));
    $('#pst').innerHTML = ['Betaald', 'Nog te betalen', 'Wachtlijst'].map(s => `<div class="stat"><b>${teams.filter(t => t.status === s).length}</b>${s.toLowerCase()}</div>`).join('');
    $('#list').innerHTML = teams.length ? `<div class="tablewrap"><table><thead><tr><th class="num">Nr</th><th>Ploeg</th><th>Status</th><th>Eerder</th>${isAdmin() ? '<th></th>' : ''}</tr></thead>
      <tbody>${teams.map(t => `<tr><td class="num">${t.nr}</td><td>${esc(t.name)}</td>
        <td>${isAdmin() ? `<select data-st="${t.id}">${['Betaald', 'Nog te betalen', 'Wachtlijst'].map(s => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select>` : esc(t.status)}</td>
        <td class="small muted">${(past[canon(key(t.name))] || []).join(', ')}</td>
        ${isAdmin() ? `<td><button class="btn ghost small" data-del="${t.id}">✕</button></td>` : ''}</tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Nog geen ploegen.</p>';
  }));
  if (!isAdmin()) return;
  $('#add').onclick = async () => {
    const nr = parseInt($('#nr').value, 10), name = $('#nm').value.trim();
    if (!nr || !name) return toast('Nummer en naam invullen');
    await setDoc(doc(col, String(nr)), { nr, name, key: key(name), status: $('#st').value, updated: serverTimestamp() });
    $('#nr').value = nr + 1; $('#nm').value = ''; $('#nm').focus(); toast('Ploeg ' + nr + ' bewaard');
  };
  $('#list').onchange = async ev => { const id = ev.target.dataset.st; if (id) { await setDoc(doc(col, id), { status: ev.target.value }, { merge: true }); toast('Bewaard'); } };
  $('#list').onclick = async ev => { const id = ev.target.dataset.del; if (id && confirm('Ploeg ' + id + ' verwijderen?')) { await deleteDoc(doc(col, id)); toast('Verwijderd'); } };
}

async function viewBeheer() {
  if (!isAdmin()) { location.hash = '#/'; return; }
  const eds = await loadEditions(true);
  const act = activeEdition();
  app.innerHTML = `<h1>Beheer</h1>
    <div class="grid">
      <div class="card"><h2>Leden</h2><p class="small muted">Leden zien ploegen en archief; geen financiën of contactgegevens.</p>
        <div id="members"></div>
        <div class="row" style="margin-top:.6rem"><input id="mm" placeholder="gmail-adres" style="flex:1;min-width:160px"><input id="mn" placeholder="Naam" style="width:110px">
        <button class="btn small" id="madd">+</button></div></div>
      ${NEXT_ON ? `<div class="card"><h2>Editie</h2>${act ? `<p>Actief: <b>${act.year} · ${esc(act.title)}</b></p>` : '<p class="muted">Geen actieve editie.</p>'}
        <div class="row"><input id="ey" type="number" placeholder="Jaar" style="width:90px" value="${act?.year || new Date().getFullYear() + 1}">
        <input id="et" placeholder="Titel" style="flex:1;min-width:140px" value="${esc(act?.title || 'The Greatest KIPZ')}"></div>
        <div class="row" style="margin-top:.5rem"><input id="ed" type="date" value="${esc(act?.date || '')}"><input id="ev" placeholder="Zaal" value="${esc(act?.venue || 'OC Velzeke')}" style="flex:1"></div>
        <button class="btn small" id="esave" style="margin-top:.6rem">Bewaren</button></div>` : ''}
      <div class="card"><h2>Archief</h2><p class="small muted">Importeert edities 2017–2026, eindstanden 2017–2026 (scores per ronde vanaf 2022) en alle nummers met hoeveel ploegen het juist hadden. Veilig om opnieuw te draaien: overschrijft het archief.</p>
        <p>Nu: <b>${eds.filter(e => e.status === 'archief').length}</b> edities in het archief.</p>
        <button class="btn small" id="imp">Archief importeren</button></div>
      ${MATRIX_ON ? `<div class="card"><h2>Matrix</h2><p class="small muted">Importeert de 11 rondes van 2026 (nummers, jaartallen, scores per lid) uit het matrixbestand. Het Google-bestand zelf blijft ongewijzigd.</p>
        <button class="btn small" id="impM">Matrix 2026 importeren</button>
        ${act ? `<h3 style="margin-top:1rem">Instellingen ${act.year}</h3>
        <label class="small">Leden die scoren (naam, komma's)<br><input id="cS" style="width:100%" value="${esc((act.matrixConfig || DEFAULT_CFG).scorers.map(x => x.n).join(', '))}"></label>
        <div class="row small" style="margin-top:.4rem">Weggever ≤ <input id="cW" type="number" step="0.1" style="width:5em" value="${(act.matrixConfig || DEFAULT_CFG).weggever}">
          Kraker ≥ <input id="cK" type="number" step="0.1" style="width:5em" value="${(act.matrixConfig || DEFAULT_CFG).kraker}"></div>
        <div class="row small" style="margin-top:.4rem">Doel per ronde: <input id="cGw" type="number" style="width:3.5em" value="${(act.matrixConfig || DEFAULT_CFG).goal.w}">W
          <input id="cGm" type="number" style="width:3.5em" value="${(act.matrixConfig || DEFAULT_CFG).goal.m}">M <input id="cGk" type="number" style="width:3.5em" value="${(act.matrixConfig || DEFAULT_CFG).goal.k}">K
          van <input id="cN" type="number" style="width:3.5em" value="${(act.matrixConfig || DEFAULT_CFG).perRound}"></div>
        <label class="small">Decennia-doel in % (50s…20s)<br><input id="cD" style="width:100%" value="${Object.values((act.matrixConfig || DEFAULT_CFG).decades).join(', ')}"></label>
        <button class="btn small" id="cSave" style="margin-top:.5rem">Instellingen bewaren</button>` : ''}</div>` : ''}
      <div class="card"><h2>Back-up</h2><p class="small muted">Download alles als json, voor de Drive-map van het jaar.</p>
        <button class="btn small ghost" id="exp">Exporteren</button></div>
    </div>`;
  unsub.push(onSnapshot(collection(db, 'members'), snap => {
    $('#members').innerHTML = `<table><tbody>${ADMINS.map(m => `<tr><td>${esc(m)}</td><td><span class="pill">beheer</span></td><td></td></tr>`).join('')}
      ${snap.docs.map(d => `<tr><td>${esc(d.id)}</td><td>${esc(d.data().name || '')}</td><td><button class="btn ghost small" data-rm="${esc(d.id)}">✕</button></td></tr>`).join('')}</tbody></table>`;
  }));
  $('#members').onclick = async ev => { const id = ev.target.dataset.rm; if (id && confirm(id + ' verwijderen?')) await deleteDoc(doc(db, 'members', id)); };
  $('#madd').onclick = async () => {
    const m = $('#mm').value.trim().toLowerCase(); if (!m.includes('@')) return toast('Geef een e-mailadres');
    await setDoc(doc(db, 'members', m), { name: $('#mn').value.trim(), role: 'lid', added: serverTimestamp() });
    $('#mm').value = ''; $('#mn').value = ''; toast('Lid toegevoegd');
  };
  if ($('#esave')) $('#esave').onclick = async () => {
    const y = parseInt($('#ey').value, 10); if (!y) return toast('Jaar invullen');
    await setDoc(doc(db, 'editions', String(y)), { year: y, title: $('#et').value.trim(), date: $('#ed').value || null, venue: $('#ev').value.trim(), status: 'voorbereiding' }, { merge: true });
    S.editions = null; toast('Editie bewaard'); viewBeheer();
  };
  $('#imp').onclick = async ev => {
    ev.target.disabled = true; ev.target.textContent = 'Bezig…';
    try { const n = await importArchive(); S.editions = null; S.songs = null; toast(`Archief geïmporteerd: ${n} edities`); viewBeheer(); }
    catch (e) { console.error(e); toast('Import mislukt: ' + e.message); ev.target.disabled = false; ev.target.textContent = 'Archief importeren'; }
  };
  $('#exp').onclick = exportAll;
  if ($('#impM')) $('#impM').onclick = async ev => {
    ev.target.disabled = true;
    try { toast(`Matrix 2026: ${await importMatrix2026()} rondes geïmporteerd`); S.editions = null; } catch (e) { toast('Import mislukt: ' + e.message); }
    ev.target.disabled = false;
  };
  if ($('#cSave')) $('#cSave').onclick = async () => {
    const names = $('#cS').value.split(',').map(x => x.trim()).filter(Boolean);
    const decs = $('#cD').value.split(',').map(x => parseFloat(x.trim()) || 0);
    const years = Object.keys(DEFAULT_CFG.decades);
    const cfg = { scorers: names.map(n => ({ k: key(n).split(' ')[0], n })), weggever: +$('#cW').value, kraker: +$('#cK').value,
      goal: { w: +$('#cGw').value, m: +$('#cGm').value, k: +$('#cGk').value }, perRound: +$('#cN').value,
      decades: Object.fromEntries(years.map((y, i) => [y, decs[i] ?? 0])) };
    await saveConfig(act.year, cfg); S.editions = null; toast('Instellingen bewaard');
  };
}

async function importArchive() {
  const data = await (await fetch('data/archief.json', { cache: 'no-store' })).json();
  const b = writeBatch(db);
  for (const [y, e] of Object.entries(data.editions)) {
    const r = data.rankings[y];
    b.set(doc(db, 'editions', y), { ...e, rounds: r?.rounds || [], ranking: r?.teams || [], imported: serverTimestamp() });
    b.set(doc(db, 'archive', 'songs_' + y), { year: +y, songs: data.songs[y] || [] });
  }
  await b.commit();
  return Object.keys(data.editions).length;
}

async function exportAll() {
  const out = { exported: new Date().toISOString(), editions: {}, archive: {}, members: {} };
  for (const d of (await getDocs(collection(db, 'editions'))).docs) {
    const teams = await getDocs(collection(db, 'editions', d.id, 'teams'));
    out.editions[d.id] = { ...d.data(), teams: teams.docs.map(t => t.data()) };
  }
  (await getDocs(collection(db, 'archive'))).docs.forEach(d => out.archive[d.id] = d.data());
  (await getDocs(collection(db, 'members'))).docs.forEach(d => out.members[d.id] = d.data());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
  a.download = `kipz-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
}
