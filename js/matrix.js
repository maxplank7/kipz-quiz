// Antwoordenmatrix: rondes samenstellen, scoren per lid, herhalingen en decennia bewaken
import { db, doc, getDocs, setDoc, updateDoc, deleteDoc, deleteField, collection, onSnapshot, writeBatch, serverTimestamp } from './firebase.js';

export const DEFAULT_CFG = {
  scorers: [{ k: 'matt', n: 'Matt' }, { k: 'maxim', n: 'Maxim' }, { k: 'brecht', n: 'Brecht' }, { k: 'ruslan', n: 'Ruslan' }, { k: 'sander', n: 'Sander' }],
  weggever: 1.5, kraker: 3.8, goal: { w: 5, m: 7, k: 3 }, perRound: 15,
  decades: { 1950: 3, 1960: 6, 1970: 15, 1980: 15, 1990: 15, 2000: 18, 2010: 18, 2020: 10 }
};
const STATUS = ['idee', 'bezig', 'te bevestigen', 'klaar'];
const LBL = { weggever: 'weggever', matig: 'matig', kraker: 'kraker' };

let X; // context uit app.js: { S, app, esc, toast, loadEditions, loadSongs, isAdmin, addUnsub, $ }
export function initMatrix(ctx) { X = ctx; }

/* ---------- rekenwerk ---------- */
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, 'and').replace(/^the /, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const songKey = s => norm(s.artist) + '|' + norm(s.title);
const decade = y => y ? Math.floor(y / 10) * 10 : null;
const cfgOf = e => ({ ...DEFAULT_CFG, ...(e?.matrixConfig || {}) });
const ordered = r => Object.entries(r.songs || {}).map(([id, s]) => ({ id, ...s })).sort((a, b) => (a.sub - b.sub) || (a.o - b.o));
function avgScore(s) { const v = Object.values(s.scores || {}).filter(x => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function level(avg, cfg) { if (avg == null) return ''; return avg <= cfg.weggever ? 'weggever' : avg >= cfg.kraker ? 'kraker' : 'matig'; }

async function archiveIndex(year) {
  const all = await X.loadSongs();
  const full = new Map(), title = new Map();
  for (const s of all) {
    if (String(s.year) === String(year) || !s.title) continue;
    if (s.artist) { const k = songKey(s); (full.get(k) || full.set(k, []).get(k)).push(s.year); }
    if (s.artist) { const t = norm(s.title); (title.get(t) || title.set(t, []).get(t)).push(s.year); }
  }
  return { full, title };
}
// Herhalingen: eerder gespeeld (archief), dubbel in ronde, artiest ook in andere ronde van dezelfde editie
function repeats(rounds, idx) {
  const out = {}; const artistRounds = new Map();
  for (const r of rounds) for (const s of ordered(r)) if (s.artist) {
    const a = norm(s.artist); if (!artistRounds.has(a)) artistRounds.set(a, new Set()); artistRounds.get(a).add(r.title);
  }
  for (const r of rounds) {
    const seen = new Map();
    for (const s of ordered(r)) {
      if (!s.artist && !s.title) continue;
      const msg = []; let sev = 0; const k = songKey(s);
      const yrs = idx.full.get(k);
      if (yrs) { msg.push('eerder gespeeld (' + [...new Set(yrs)].join(', ') + ')'); sev = 2; }
      else { const ty = idx.title.get(norm(s.title)); if (ty && s.title) { msg.push('titel eerder (' + [...new Set(ty)].join(', ') + ')'); sev = Math.max(sev, 1); } }
      if (seen.has(k)) { msg.push('dubbel in ronde'); sev = 2; } seen.set(k, 1);
      const other = [...(artistRounds.get(norm(s.artist)) || [])].filter(t => t !== r.title);
      if (s.artist && other.length) { msg.push('artiest ook in ' + other.join(', ')); sev = Math.max(sev, 1); }
      if (msg.length) out[r.id + '/' + s.id] = { msg: msg.join(' · '), sev };
    }
  }
  return out;
}
function roundStats(r, cfg, rep) {
  const songs = ordered(r).filter(s => s.artist || s.title);
  const avgs = songs.map(avgScore).filter(v => v != null);
  const lv = songs.map(s => level(avgScore(s), cfg));
  const perScorer = {};
  for (const sc of cfg.scorers) { const v = songs.map(s => s.scores?.[sc.k]).filter(x => typeof x === 'number'); perScorer[sc.k] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
  const dec = {}; songs.forEach(s => { const d = decade(s.year); if (d) dec[d] = (dec[d] || 0) + 1; });
  return {
    filled: songs.length, confirmed: songs.filter(s => s.confirmed).length,
    avg: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null,
    w: lv.filter(l => l === 'weggever').length, m: lv.filter(l => l === 'matig').length, k: lv.filter(l => l === 'kraker').length,
    rep: songs.filter(s => rep[r.id + '/' + s.id]?.sev === 2).length, perScorer, dec, noYear: songs.filter(s => !s.year).length
  };
}
const f2 = v => v == null ? '–' : v.toFixed(2).replace('.', ',');

async function editionFor(year) {
  const eds = await X.loadEditions();
  if (year) return eds.find(e => String(e.year) === String(year));
  return eds.find(e => e.status !== 'archief') || eds[0];
}
const readOnly = e => e.status === 'archief' && !X.isAdmin();

/* ---------- overzicht ---------- */
export async function viewMatrix(year) {
  const { app, esc, $ } = X;
  const e = await editionFor(year);
  if (!e) { app.innerHTML = '<p>Geen editie gevonden.</p>'; return; }
  const cfg = cfgOf(e); const idx = await archiveIndex(e.year);
  const eds = await X.loadEditions();
  app.innerHTML = `<div class="row" style="justify-content:space-between"><h1>Matrix · ${e.year}</h1>
      <div class="row"><select id="yr">${eds.map(x => `<option value="${x.year}" ${x.year === e.year ? 'selected' : ''}>${x.year} · ${esc(x.title)}</option>`).join('')}</select>
      <button class="btn small ghost" id="xls">Excel</button>${!readOnly(e) ? '<button class="btn small" id="newR">+ Ronde</button>' : ''}</div></div>
    <p class="muted small">${esc(e.title)} · score per nummer: 1 = weggever, 3 = ken titel of uitvoerder, 5 = nooit van gehoord · weggever ≤ ${cfg.weggever}, kraker ≥ ${cfg.kraker}${e.status === 'archief' ? ' · <b>archief, alleen lezen</b>' : ''}</p>
    <div id="mx"><p class="muted">Laden…</p></div>`;
  $('#yr').onchange = ev => location.hash = '#/matrix/' + ev.target.value;
  const col = collection(db, 'editions', String(e.year), 'matrix');
  let rounds = [];
  X.addUnsub(onSnapshot(col, snap => {
    rounds = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.nr - b.nr);
    render();
  }));
  $('#xls').onclick = () => exportXlsx(e, rounds, cfg, idx);
  if ($('#newR')) $('#newR').onclick = async () => {
    const nr = (rounds.at(-1)?.nr || 0) + 1, id = 'r' + String(nr).padStart(2, '0') + '-' + Date.now().toString(36).slice(-4);
    await setDoc(doc(col, id), { nr, title: 'Nieuwe ronde', explain: '', type: '1x15', owner: X.S.scorerName || '', status: 'idee', subthemes: [''], songs: {}, created: serverTimestamp() });
    location.hash = `#/ronde/${e.year}/${id}`;
  };
  function render() {
    const rep = repeats(rounds, idx);
    const st = rounds.map(r => ({ r, s: roundStats(r, cfg, rep) }));
    const tot = st.reduce((a, { s }) => ({ filled: a.filled + s.filled, confirmed: a.confirmed + s.confirmed, w: a.w + s.w, m: a.m + s.m, k: a.k + s.k, rep: a.rep + s.rep }), { filled: 0, confirmed: 0, w: 0, m: 0, k: 0, rep: 0 });
    const decs = Object.keys(cfg.decades).map(Number);
    const decCount = {}; st.forEach(({ s }) => Object.entries(s.dec).forEach(([d, n]) => decCount[d] = (decCount[d] || 0) + n));
    const totDec = Object.values(decCount).reduce((a, b) => a + b, 0);
    const okCls = (v, goal) => v === goal ? '' : 'style="color:var(--red)"';
    $('#mx').innerHTML = `
      <h2>1. Rondes</h2>
      <div class="tablewrap"><table><thead><tr><th class="num">#</th><th>Ronde</th><th>Type</th><th>Owner</th><th class="num">Ingevuld</th><th class="num">Bevestigd</th>
        <th class="num">Gem.</th><th class="num">Weggevers</th><th class="num">Matig</th><th class="num">Krakers</th><th class="num">Herhalingen</th><th>Status</th></tr></thead>
      <tbody>${st.map(({ r, s }) => `<tr><td class="num">${r.nr}</td><td><a href="#/ronde/${e.year}/${r.id}"><b>${esc(r.title)}</b></a></td><td>${esc(r.type)}</td><td>${esc(r.owner || '')}</td>
        <td class="num" ${okCls(s.filled, cfg.perRound)}>${s.filled}</td><td class="num">${s.confirmed}</td><td class="num">${f2(s.avg)}</td>
        <td class="num" ${okCls(s.w, cfg.goal.w)}>${s.w}</td><td class="num" ${okCls(s.m, cfg.goal.m)}>${s.m}</td><td class="num" ${okCls(s.k, cfg.goal.k)}>${s.k}</td>
        <td class="num" ${s.rep ? 'style="color:var(--red);font-weight:800"' : ''}>${s.rep}</td><td><span class="pill ${r.status === 'klaar' ? '' : 'red'}">${esc(r.status)}</span></td></tr>`).join('')}
        <tr><td></td><td><b>Totaal</b></td><td></td><td></td><td class="num"><b>${tot.filled}</b></td><td class="num">${tot.confirmed}</td><td></td><td class="num">${tot.w}</td><td class="num">${tot.m}</td><td class="num">${tot.k}</td><td class="num">${tot.rep}</td><td></td></tr>
        <tr class="muted"><td></td><td>Doel per ronde</td><td></td><td></td><td class="num">${cfg.perRound}</td><td></td><td></td><td class="num">${cfg.goal.w}</td><td class="num">${cfg.goal.m}</td><td class="num">${cfg.goal.k}</td><td class="num">0</td><td></td></tr>
      </tbody></table></div>
      ${!rounds.length ? '<p class="muted">Nog geen rondes. Klik op <b>+ Ronde</b>.</p>' : ''}
      <h2 style="margin-top:1.5rem">2. Decennia</h2>
      <div class="tablewrap"><table><thead><tr><th>Decennium</th><th class="num">Doel %</th><th class="num">Doel</th><th class="num">Aantal</th><th class="num">Aandeel</th><th class="num">Verschil</th><th></th></tr></thead>
      <tbody>${decs.map(d => { const goal = totDec * cfg.decades[d] / 100, n = decCount[d] || 0, diff = n - goal;
        return `<tr><td>${d}s</td><td class="num">${cfg.decades[d]}%</td><td class="num">${goal.toFixed(1)}</td><td class="num">${n}</td>
          <td class="num">${totDec ? (100 * n / totDec).toFixed(1) : 0}%</td><td class="num" ${Math.abs(diff) >= 3 ? 'style="color:var(--red);font-weight:800"' : ''}>${diff > 0 ? '+' : ''}${diff.toFixed(1)}</td>
          <td style="width:30%"><div class="bar"><i style="width:${totDec ? Math.min(100, 300 * n / totDec) : 0}%"></i></div></td></tr>`; }).join('')}
        <tr><td><b>Totaal</b></td><td class="num">${Object.values(cfg.decades).reduce((a, b) => a + b, 0)}%</td><td></td><td class="num"><b>${totDec}</b></td><td></td><td></td><td class="small muted">${st.reduce((a, { s }) => a + s.noYear, 0)} zonder jaartal</td></tr>
      </tbody></table></div>
      <h2 style="margin-top:1.5rem">3. Matrix per ronde</h2>
      <div class="tablewrap"><table><thead><tr><th>Ronde</th>${decs.map(d => `<th class="num">${String(d).slice(2)}s</th>`).join('')}
        ${cfg.scorers.map(sc => `<th class="num">${esc(sc.n)}</th>`).join('')}<th class="num">Gem.</th></tr></thead>
      <tbody>${st.map(({ r, s }) => `<tr><td><a href="#/ronde/${e.year}/${r.id}">${esc(r.title)}</a></td>${decs.map(d => `<td class="num">${s.dec[d] || ''}</td>`).join('')}
        ${cfg.scorers.map(sc => `<td class="num">${f2(s.perScorer[sc.k])}</td>`).join('')}<td class="num"><b>${f2(s.avg)}</b></td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">Gemiddelde per lid laat zien wie strenger of milder scoort. Rood = afwijking van het doel.</p>`;
  }
}

/* ---------- ronde-editor ---------- */
export async function viewRonde(year, id) {
  const { app, esc, $, toast } = X;
  const e = await editionFor(year);
  const cfg = cfgOf(e); const idx = await archiveIndex(e.year);
  const ro = readOnly(e);
  const me = X.S.scorer; const canAll = X.isAdmin();
  const ref = doc(db, 'editions', String(e.year), 'matrix', id);
  let all = [], r = null, pending = false;
  app.innerHTML = `<a href="#/matrix/${e.year}" class="small">← matrix ${e.year}</a><div id="re"><p class="muted">Laden…</p></div>`;
  const root = $('#re');
  X.addUnsub(onSnapshot(collection(db, 'editions', String(e.year), 'matrix'), snap => {
    all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    r = all.find(x => x.id === id);
    if (!r) { root.innerHTML = '<p>Ronde niet gevonden (verwijderd?).</p>'; return; }
    if (root.contains(document.activeElement) && document.activeElement.matches('input,select,textarea')) { pending = true; return; }
    render();
  }));
  root.addEventListener('focusout', () => setTimeout(() => { if (pending && !root.contains(document.activeElement)) { pending = false; render(); } }, 60));

  const save = async (field, value) => {
    try { await updateDoc(ref, { [field]: value, updated: serverTimestamp() }); }
    catch (err) { toast('Niet bewaard: ' + err.code); }
  };
  function render() {
    const rep = repeats(all, idx); const s = roundStats(r, cfg, rep);
    const subs = r.type === '3x5' ? [0, 1, 2] : [0];
    const songs = ordered(r);
    const dis = ro ? 'disabled' : '';
    const scoreCell = (song, sc) => {
      const v = song.scores?.[sc.k];
      if (ro || !(canAll || sc.k === me)) return `<td class="num ${sc.k === me ? 'me' : ''}">${v ?? ''}</td>`;
      return `<td class="num"><select data-sc="${song.id}|${sc.k}" class="sc ${sc.k === me ? 'mine' : ''}"><option></option>${[1, 2, 3, 4, 5].map(n => `<option ${v === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>`;
    };
    root.innerHTML = `
      <div class="row" style="align-items:flex-end">
        <input class="h1in" data-f="title" value="${esc(r.title)}" ${dis}>
        <span class="pill">${s.filled}/${cfg.perRound}</span><span class="pill">${s.w} W · ${s.m} M · ${s.k} K</span>
        ${s.rep ? `<span class="pill red">${s.rep} herhaling${s.rep > 1 ? 'en' : ''}</span>` : ''}</div>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr));margin:.8rem 0">
        <label class="small">Type<br><select data-f="type" ${dis}>${['1x15', '3x5'].map(t => `<option ${r.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="small">Owner<br><input data-f="owner" value="${esc(r.owner || '')}" ${dis}></label>
        <label class="small">Status<br><select data-f="status" ${dis}>${STATUS.map(t => `<option ${r.status === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="small">Knipper<br><input data-f="knipper" value="${esc(r.knipper || '')}" ${dis}></label>
        <label class="small">Tipblad (link)<br><input data-f="tipblad" value="${esc(r.tipblad || '')}" ${dis}></label>
        <label class="small">Volgorde<br><input data-f="nr" type="number" value="${r.nr}" ${dis}></label>
      </div>
      <label class="small">Uitleg / bron<br><input data-f="explain" value="${esc(r.explain || '')}" style="width:100%" ${dis}></label>
      ${subs.map(si => {
        const list = songs.filter(x => (x.sub || 0) === si);
        return `<h3 style="margin-top:1.2rem">${r.type === '3x5' ? `<input data-sub="${si}" value="${esc(r.subthemes?.[si] || '')}" placeholder="Subthema ${'ABC'[si]}" ${dis}>` : ''}</h3>
        <div class="tablewrap"><table class="ed"><thead><tr><th class="num">#</th><th>Uitvoerder</th><th>Titel</th><th class="num">Jaar</th><th class="num">Dec.</th><th>Herhaling</th><th>✓</th><th>YouTube</th><th>Commentaar</th>
          ${cfg.scorers.map(sc => `<th class="num ${sc.k === me ? 'me' : ''}">${esc(sc.n)}</th>`).join('')}<th class="num">Gem.</th><th>Niveau</th>${ro ? '' : '<th></th>'}</tr></thead>
        <tbody>${list.map((song, i) => { const a = avgScore(song), lv = level(a, cfg), rp = rep[r.id + '/' + song.id];
          return `<tr><td class="num">${songs.indexOf(song) + 1}</td>
          <td><input data-s="${song.id}|artist" value="${esc(song.artist || '')}" ${dis}></td>
          <td><input data-s="${song.id}|title" value="${esc(song.title || '')}" ${dis}></td>
          <td class="num"><input data-s="${song.id}|year" type="number" value="${song.year ?? ''}" style="width:5.2em" ${dis}></td>
          <td class="num muted">${decade(song.year) || ''}</td>
          <td class="small" style="white-space:normal;min-width:140px;${rp ? `color:${rp.sev === 2 ? 'var(--red-ink)' : 'var(--warn)'}` : ''}">${rp ? esc(rp.msg) : ''}</td>
          <td><input type="checkbox" data-s="${song.id}|confirmed" ${song.confirmed ? 'checked' : ''} ${dis}></td>
          <td>${song.youtube ? `<a href="${esc(song.youtube)}" target="_blank" rel="noopener">▶</a> ` : ''}<input data-s="${song.id}|youtube" value="${esc(song.youtube || '')}" placeholder="url" style="width:7em" ${dis}></td>
          <td><input data-s="${song.id}|comment" value="${esc(song.comment || '')}" ${dis}></td>
          ${cfg.scorers.map(sc => scoreCell(song, sc)).join('')}
          <td class="num"><b>${f2(a)}</b></td><td>${lv ? `<span class="lbl ${lv === 'matig' ? 'gemiddeld' : lv}">${lv}</span>` : ''}</td>
          ${ro ? '' : `<td><button class="btn ghost small" data-del="${song.id}">✕</button></td>`}</tr>`; }).join('')}</tbody></table></div>
        ${ro ? '' : `<button class="btn small ghost" data-add="${si}" style="margin-top:.4rem">+ Nummer</button>`}`;
      }).join('')}
      ${ro ? '' : `<p style="margin-top:2rem"><button class="btn small ghost" id="delR">Ronde verwijderen</button></p>`}`;
  }
  root.addEventListener('change', ev => {
    const t = ev.target; if (ro) return;
    if (t.dataset.f) { const v = t.dataset.f === 'nr' ? parseInt(t.value, 10) || 0 : t.value; save(t.dataset.f, v); }
    else if (t.dataset.sub != null) { const subs = [...(r.subthemes || ['', '', ''])]; while (subs.length < 3) subs.push(''); subs[+t.dataset.sub] = t.value; save('subthemes', subs); }
    else if (t.dataset.s) {
      const [sid, f] = t.dataset.s.split('|');
      const v = f === 'confirmed' ? t.checked : f === 'year' ? (parseInt(t.value, 10) || null) : t.value.trim();
      save(`songs.${sid}.${f}`, v);
    } else if (t.dataset.sc) {
      const [sid, k] = t.dataset.sc.split('|');
      save(`songs.${sid}.scores.${k}`, t.value ? parseInt(t.value, 10) : deleteField());
    }
  });
  root.addEventListener('click', async ev => {
    const t = ev.target; if (ro) return;
    if (t.dataset.add != null) {
      const o = Math.max(0, ...Object.values(r.songs || {}).map(x => x.o || 0)) + 1;
      const sid = 's' + Date.now().toString(36);
      await save(`songs.${sid}`, { o, sub: +t.dataset.add, artist: '', title: '', year: null, youtube: '', comment: '', confirmed: false, scores: {} });
      setTimeout(() => root.querySelector(`[data-s="${sid}|artist"]`)?.focus(), 150);
    } else if (t.dataset.del) {
      const song = r.songs[t.dataset.del];
      if (confirm(`${song.artist || '?'} – ${song.title || '?'} verwijderen?`)) save(`songs.${t.dataset.del}`, deleteField());
    } else if (t.id === 'delR' && confirm(`Ronde "${r.title}" met ${Object.keys(r.songs || {}).length} nummers verwijderen?`)) {
      await deleteDoc(ref); location.hash = '#/matrix/' + e.year;
    }
  });
}

/* ---------- instellingen & import (beheer) ---------- */
export async function saveConfig(year, cfg) { await setDoc(doc(db, 'editions', String(year)), { matrixConfig: cfg }, { merge: true }); }

export async function importMatrix2026() {
  const rounds = await (await fetch('data/matrix2026.json', { cache: 'no-store' })).json();
  const b = writeBatch(db);
  for (const r of rounds) b.set(doc(db, 'editions', '2026', 'matrix', r.id), { ...r, imported: serverTimestamp() });
  b.set(doc(db, 'editions', '2026'), { matrixConfig: DEFAULT_CFG }, { merge: true });
  await b.commit();
  return rounds.length;
}

/* ---------- Excel-export ---------- */
async function loadXlsx() {
  if (window.XLSX) return window.XLSX;
  await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
  return window.XLSX;
}
async function exportXlsx(e, rounds, cfg, idx) {
  const XLSX = await loadXlsx(); const rep = repeats(rounds, idx);
  const wb = XLSX.utils.book_new();
  const ov = [['#', 'Ronde', 'Type', 'Owner', 'Ingevuld', 'Bevestigd', 'Gem. score', 'Weggevers', 'Matig', 'Krakers', 'Herhalingen', 'Status']];
  rounds.forEach(r => { const s = roundStats(r, cfg, rep); ov.push([r.nr, r.title, r.type, r.owner, s.filled, s.confirmed, s.avg && +s.avg.toFixed(2), s.w, s.m, s.k, s.rep, r.status]); });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ov), 'OVERZICHT');
  const used = new Set();
  for (const r of rounds) {
    const rows = [[r.title], [r.explain || ''], [], ['#', 'Subthema', 'Uitvoerder', 'Titel', 'Jaartal', 'Decennium', 'Herhaling', 'Bevestigd', 'YouTube', 'Commentaar', ...cfg.scorers.map(s => s.n), 'Gemiddeld', 'Niveau']];
    ordered(r).forEach((s, i) => { const a = avgScore(s); rows.push([i + 1, r.subthemes?.[s.sub] || '', s.artist, s.title, s.year, decade(s.year), rep[r.id + '/' + s.id]?.msg || '', s.confirmed ? 'JA' : '', s.youtube, s.comment, ...cfg.scorers.map(sc => s.scores?.[sc.k] ?? ''), a && +a.toFixed(2), level(a, cfg)]); });
    let name = `R${r.nr} - ${r.title}`.replace(/[\\/?*[\]:]/g, '').slice(0, 31); while (used.has(name)) name = name.slice(0, 29) + '_' + used.size; used.add(name);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  XLSX.writeFile(wb, `${e.year} - ${e.title} - matrix.xlsx`.replace(/[\\/:*?"<>|]/g, ''));
}
