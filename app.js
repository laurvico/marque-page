'use strict';
{
/* =========================================================
   Marque-page — collection de mangas & livres
   Sans config Supabase : données sur l'appareil (localStorage)
   Avec config Supabase : synchro multi-appareils + partage
   ========================================================= */

const CFG = window.APP_CONFIG || {};
const REMOTE = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js';
const ZXING_JS = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
const shareName = (new URLSearchParams(location.search).get('u') || '').toLowerCase().trim();

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowISO = () => new Date().toISOString();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
const FIELDS = ['id', 'isbn', 'title', 'authors', 'cover_url', 'kind', 'series', 'volume', 'status', 'reading',
  'current_page', 'page_count', 'note', 'last_read_at', 'created_at'];
const pick = b => { const o = {}; for (const k of FIELDS) if (b[k] !== undefined) o[k] = b[k]; return o; };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

function loadScript(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => ko(new Error('chargement impossible'));
    document.head.appendChild(s);
  });
}

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch { t.style.display = 'block'; }
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { try { t.hidePopover(); } catch { t.style.display = 'none'; } }, ms);
}

/* ---------------- Stockage local ---------------- */
const LocalStore = {
  key: 'mp_data_v1',
  _load() { try { return JSON.parse(localStorage.getItem(this.key)) || { books: [], series: [] }; } catch { return { books: [], series: [] }; } },
  _save(d) { localStorage.setItem(this.key, JSON.stringify(d)); },
  async init() { return true; },
  async all() { return this._load(); },
  async saveBook(b) {
    const d = this._load(), t = nowISO();
    const i = b.id ? d.books.findIndex(x => x.id === b.id) : -1;
    let r;
    if (i < 0) { r = { ...b, id: b.id || uuid(), created_at: b.created_at || t, updated_at: t }; d.books.push(r); }
    else { r = { ...d.books[i], ...b, updated_at: t }; d.books[i] = r; }
    this._save(d); return r;
  },
  async deleteBook(id) { const d = this._load(); d.books = d.books.filter(b => b.id !== id); this._save(d); },
  async saveSeries(s) {
    const d = this._load(); const i = d.series.findIndex(x => x.name === s.name);
    if (i < 0) d.series.push(s); else d.series[i] = { ...d.series[i], ...s };
    this._save(d); return s;
  }
};

/* ---------------- Supabase ---------------- */
const RemoteStore = {
  sb: null, user: null, profile: null,
  async init() {
    this.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await this.sb.auth.getSession();
    this.user = data.session?.user || null;
    if (this.user) await this.loadProfile();
    return !!this.user;
  },
  async loadProfile() {
    let { data } = await this.sb.from('profiles').select('*').eq('id', this.user.id).maybeSingle();
    if (!data) ({ data } = await this.sb.from('profiles').insert({ id: this.user.id }).select().single());
    this.profile = data || { id: this.user.id, is_public: false };
  },
  async signIn(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    this.user = data.user; await this.loadProfile();
  },
  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw error;
    if (data.session) { this.user = data.user; await this.loadProfile(); return true; }
    return false;
  },
  async signOut() { await this.sb.auth.signOut(); this.user = null; },
  async all() {
    const [b, s] = await Promise.all([
      this.sb.from('books').select('*').eq('user_id', this.user.id).order('created_at'),
      this.sb.from('series_meta').select('*').eq('user_id', this.user.id)
    ]);
    if (b.error) throw b.error; if (s.error) throw s.error;
    return { books: b.data, series: s.data };
  },
  async saveBook(b) {
    const row = { ...pick(b), user_id: this.user.id, updated_at: nowISO() };
    if (!row.id) delete row.id;
    const { data, error } = await this.sb.from('books').upsert(row).select().single();
    if (error) throw error; return data;
  },
  async deleteBook(id) { const { error } = await this.sb.from('books').delete().eq('id', id); if (error) throw error; },
  async saveSeries(s) {
    const { error } = await this.sb.from('series_meta').upsert({ user_id: this.user.id, name: s.name, total_volumes: s.total_volumes }, { onConflict: 'user_id,name' });
    if (error) throw error; return s;
  },
  async saveProfile(p) {
    const { data, error } = await this.sb.from('profiles').update(p).eq('id', this.user.id).select().single();
    if (error) throw error; this.profile = data; return data;
  },
  async publicData(username) {
    const { data: p, error } = await this.sb.from('profiles').select('id,username,display_name').eq('username', username).eq('is_public', true).maybeSingle();
    if (error) throw error; if (!p) return null;
    const [b, s] = await Promise.all([
      this.sb.from('books').select('*').eq('user_id', p.id),
      this.sb.from('series_meta').select('*').eq('user_id', p.id)
    ]);
    if (b.error) throw b.error;
    return { profile: p, books: b.data, series: s.data || [] };
  }
};

/* ---------------- État ---------------- */
const S = { books: [], series: [], tab: lsGet('mp_tab', 'lectures'), filter: 'all', q: '', readonly: false };
let store = LocalStore;

const owned = () => S.books.filter(b => b.status === 'owned');
const wishes = () => S.books.filter(b => b.status === 'wish');
const label = b => (b.series && b.volume ? `${b.series} · T${b.volume}` : b.title);
const initials = t => (t || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const cover = (b, cls = '') => {
  const l = b.series ? initials(b.series) + (b.volume ? ' ' + b.volume : '') : initials(b.title);
  const img = b.cover_url && /^https:\/\//.test(b.cover_url) ? `<img src="${esc(b.cover_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
  return `<div class="cv ${cls}" data-l="${esc(l)}">${img}</div>`;
};
const empty = (t, p) => `<div class="empty"><b>${esc(t)}</b><p>${esc(p)}</p></div>`;

function seriesGroups() {
  const m = new Map();
  for (const b of S.books) {
    if (!b.series) continue;
    const k = b.series.trim();
    if (!m.has(k)) m.set(k, { name: k, books: [], total: null });
    m.get(k).books.push(b);
  }
  for (const s of S.series) if (m.has(s.name)) m.get(s.name).total = s.total_volumes;
  return [...m.values()].sort((a, b) => collator.compare(a.name, b.name));
}
function missingOf(g) {
  const have = new Set(g.books.filter(b => b.status === 'owned' && b.volume).map(b => +b.volume));
  const wish = new Set(g.books.filter(b => b.status === 'wish' && b.volume).map(b => +b.volume));
  const max = Math.max(+g.total || 0, ...have, 0);
  const miss = [];
  for (let i = 1; i <= max; i++) if (!have.has(i)) miss.push({ n: i, wished: wish.has(i) });
  return { miss, have, max };
}

/* ---------------- Vues ---------------- */
function vLectures() {
  const cur = owned().filter(b => b.reading === 'reading')
    .sort((a, b) => (b.last_read_at || '').localeCompare(a.last_read_at || ''));
  const next = seriesGroups().map(g => {
    const ob = g.books.filter(b => b.status === 'owned' && b.volume).sort((a, b) => a.volume - b.volume);
    if (!ob.length || ob.some(b => b.reading === 'reading') || !ob.some(b => b.reading === 'read')) return null;
    return ob.find(b => b.reading !== 'read') || null;
  }).filter(Boolean);
  const pile = owned().filter(b => b.reading === 'to_read' && !b.series);

  let h = `<h1 class="h">${S.readonly ? 'En cours de lecture' : 'Où j’en suis'}</h1>`;
  h += cur.length ? `<div class="list">${cur.map(cardReading).join('')}</div>`
    : empty('Aucune lecture en cours', S.readonly ? 'Rien en cours pour le moment.' : 'Ouvre un livre de ta collection et passe-le « En cours » pour poser ton marque-page.');
  if (next.length) h += `<h2 class="h2">La suite de tes séries</h2><div class="row-scroll">${next.map(b =>
    `<button class="mini" data-act="${S.readonly ? 'open' : 'start'}" data-id="${esc(b.id)}">${cover(b)}<span>${esc(label(b))}</span>${S.readonly ? '' : '<em>Commencer</em>'}</button>`).join('')}</div>`;
  if (pile.length) h += `<h2 class="h2">Pile à lire</h2><div class="row-scroll">${pile.map(b =>
    `<button class="mini" data-act="${S.readonly ? 'open' : 'start'}" data-id="${esc(b.id)}">${cover(b)}<span>${esc(b.title)}</span>${S.readonly ? '' : '<em>Commencer</em>'}</button>`).join('')}</div>`;
  return h;
}

function cardReading(b) {
  const cp = +b.current_page || 0, pc = +b.page_count || 0;
  const pct = pc ? Math.min(100, Math.round(cp / pc * 100)) : 0;
  const act = S.readonly ? '' : `<div class="rd-act">
      <button class="btn sm red" data-act="page" data-id="${esc(b.id)}">Marque-page</button>
      <button class="btn sm ghost" data-act="done" data-id="${esc(b.id)}">Terminé</button></div>`;
  return `<article class="rd">
    <button class="rd-cv" data-act="open" data-id="${esc(b.id)}" aria-label="Fiche de ${esc(label(b))}">${cover(b)}</button>
    <div>
      <h3>${esc(label(b))}</h3>
      <p class="muted">${esc(b.authors || (b.series ? b.title : ''))}</p>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <p class="pg">p. <b>${cp}</b>${pc ? ` / ${pc} · ${pct} %` : ''}</p>
      ${b.note ? `<p class="note">« ${esc(b.note)} »</p>` : ''}
      ${act}
    </div></article>`;
}

function vCollection() {
  const nM = owned().filter(b => b.kind === 'manga').length, nL = owned().length - nM;
  const f = (v, t) => `<button class="chip" data-act="filter" data-f="${v}" aria-pressed="${S.filter === v}">${t}</button>`;
  return `<h1 class="h">Collection</h1>
    <p class="sub">${nM} manga${nM > 1 ? 's' : ''} · ${nL} livre${nL > 1 ? 's' : ''}</p>
    <div class="toolbar">
      <input id="q" class="search" type="search" placeholder="Chercher un titre, un auteur, une série…" value="${esc(S.q)}" autocomplete="off">
      <div class="chips">${f('all', 'Tout')}${f('manga', 'Mangas')}${f('livre', 'Livres')}</div>
    </div>
    <div id="colList">${colList()}</div>`;
}

function colList() {
  const q = S.q.trim().toLowerCase();
  const match = b => (!q || [b.title, b.authors, b.series, b.isbn].some(x => (x || '').toLowerCase().includes(q)))
    && (S.filter === 'all' || b.kind === S.filter);
  const groups = seriesGroups().map(g => ({ ...g, all: g, books: g.books.filter(b => b.status === 'owned' && match(b)).sort((a, b) => (a.volume || 0) - (b.volume || 0)) }))
    .filter(g => g.books.length);
  const loose = owned().filter(b => !b.series && match(b)).sort((a, b) => collator.compare(a.title, b.title));
  if (!groups.length && !loose.length) {
    return owned().length ? empty('Aucun résultat', 'Essaie un autre mot ou un autre filtre.')
      : empty('Ta collection est vide', S.readonly ? 'Rien ici pour le moment.' : 'Appuie sur « Scanner » et vise le code-barres au dos d’un livre.');
  }
  let h = groups.map(g => {
    const { miss } = missingOf(g.all);
    const n = g.all.books.filter(b => b.status === 'owned').length;
    return `<section class="ser">
      <div class="ser-h"><h3>${esc(g.name)}</h3><span>${n} tome${n > 1 ? 's' : ''}${miss.length ? ` · <b class="red">${miss.length} manquant${miss.length > 1 ? 's' : ''}</b>` : ''}</span></div>
      <div class="vols">${g.books.map(b => `<button class="vol" data-act="open" data-id="${esc(b.id)}" aria-label="${esc(label(b))}">${cover(b)}<span class="vn">${esc(b.volume ?? '?')}</span>${b.reading === 'read' ? '<i class="dot read"></i>' : b.reading === 'reading' ? '<i class="dot cur"></i>' : ''}</button>`).join('')}</div>
    </section>`;
  }).join('');
  if (loose.length) h += `${groups.length ? '<h2 class="h2">Hors séries</h2>' : ''}<div class="rows">${loose.map(rowBook).join('')}</div>`;
  h += `<div class="legend"><span><i style="background:var(--red)"></i>en cours</span><span><i style="background:var(--green)"></i>lu</span></div>`;
  return h;
}

function rowBook(b) {
  const tag = b.reading === 'reading' ? '<span class="tag cur">En cours</span>' : b.reading === 'read' ? '<span class="tag read">Lu</span>' : '<span class="tag">À lire</span>';
  return `<button class="rowb" data-act="open" data-id="${esc(b.id)}">${cover(b)}<span><b>${esc(label(b))}</b><small>${esc(b.authors || '')}</small></span>${tag}</button>`;
}

function vManquants() {
  const groups = seriesGroups().filter(g => g.books.some(b => b.status === 'owned'));
  let h = `<h1 class="h">Tomes manquants</h1>
    <p class="sub">Les trous dans tes séries. ${S.readonly ? '' : 'Indique le nombre de tomes parus pour voir aussi ceux qui suivent ton dernier. Touche un tome pour l’ajouter aux envies.'}</p>`;
  if (!groups.length) return h + empty('Aucune série pour l’instant', 'Les séries apparaissent ici dès que tu ajoutes un tome avec son numéro.');
  const withMiss = [], complete = [];
  for (const g of groups) (missingOf(g).miss.length ? withMiss : complete).push(g);
  h += withMiss.map(g => {
    const { miss, max } = missingOf(g);
    return `<section class="ser">
      <div class="ser-h"><h3>${esc(g.name)}</h3><span><b class="red">${miss.length}</b> / ${max}</span></div>
      <div class="miss">${miss.map(m => S.readonly
        ? `<span class="mv ${m.wished ? 'wished' : ''}" style="display:inline-grid;place-items:center">${m.n}</span>`
        : `<button class="mv ${m.wished ? 'wished' : ''}" data-act="wishvol" data-series="${esc(g.name)}" data-n="${m.n}" aria-label="Tome ${m.n}${m.wished ? ', déjà dans les envies' : ''}">${m.n}</button>`).join('')}</div>
      ${totalInput(g)}
    </section>`;
  }).join('');
  if (complete.length) {
    h += `<h2 class="h2">Séries à jour</h2>` + complete.map(g => {
      const n = g.books.filter(b => b.status === 'owned').length;
      return `<section class="ser"><div class="ser-h"><h3>${esc(g.name)}</h3><span>${n} tome${n > 1 ? 's' : ''}</span></div>
        <p class="ok">${g.total ? 'Complète jusqu’au tome ' + esc(g.total) : 'Pas de trou. Indique le nombre de tomes parus pour vérifier la suite.'}</p>${totalInput(g)}</section>`;
    }).join('');
  }
  return h;
}
const totalInput = g => S.readonly ? '' :
  `<label class="total">Tomes parus <input type="number" inputmode="numeric" min="0" max="999" data-total="${esc(g.name)}" value="${esc(g.total ?? '')}" placeholder="?"></label>`;

function vEnvies() {
  const w = wishes().sort((a, b) => collator.compare(label(a), label(b)));
  let h = `<h1 class="h">Envies</h1><p class="sub">${w.length} livre${w.length > 1 ? 's' : ''} sur la liste</p>`;
  if (!S.readonly && REMOTE && RemoteStore.profile?.is_public && RemoteStore.profile?.username)
    h += `<button class="btn ghost sm" data-act="copyshare" style="margin-bottom:12px">Copier le lien de partage</button>`;
  if (!w.length) return h + empty('Aucune envie', S.readonly ? 'La liste est vide.' : 'Scanne un livre en librairie et choisis « Envie », ou touche un tome manquant.');
  h += `<div class="rows">${w.map(b => `<div class="rowb" role="group">
      <button class="rd-cv" data-act="open" data-id="${esc(b.id)}" aria-label="Fiche">${cover(b)}</button>
      <span data-act="open" data-id="${esc(b.id)}"><b>${esc(label(b))}</b><small>${esc(b.authors || (b.isbn ? 'ISBN ' + b.isbn : ''))}</small></span>
      ${S.readonly ? '' : `<button class="btn sm" data-act="bought" data-id="${esc(b.id)}">Je l’ai</button>`}
    </div>`).join('')}</div>`;
  return h;
}

function render() {
  const views = { lectures: vLectures, collection: vCollection, manquants: vManquants, envies: vEnvies };
  if (!views[S.tab]) S.tab = 'lectures';
  $('#view').innerHTML = views[S.tab]();
  $$('.tabs button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === S.tab ? 'page' : 'false'));
  const nMiss = seriesGroups().filter(g => g.books.some(b => b.status === 'owned')).reduce((n, g) => n + missingOf(g).miss.length, 0);
  const nWish = wishes().length;
  const bm = $('#bMiss'), bw = $('#bWish');
  bm.hidden = !nMiss; bm.textContent = nMiss > 99 ? '99+' : nMiss;
  bw.hidden = !nWish; bw.textContent = nWish > 99 ? '99+' : nWish;
  $('#seriesList').innerHTML = [...new Set(S.books.map(b => b.series).filter(Boolean))].map(s => `<option value="${esc(s)}">`).join('');
}

/* ---------------- Actions ---------------- */
async function save(b) {
  try {
    const r = await store.saveBook(pick(b));
    const i = S.books.findIndex(x => x.id === r.id);
    if (i < 0) S.books.push(r); else S.books[i] = r;
    render(); return r;
  } catch (err) { console.error(err); toast('Erreur : ' + (err.message || err), 4000); throw err; }
}

async function addWishVolume(series, n) {
  const g = seriesGroups().find(x => x.name === series);
  if (g?.books.some(b => b.status === 'wish' && +b.volume === n)) { toast(`Le tome ${n} est déjà dans tes envies`); return; }
  const ref = g?.books[0] || {};
  await save({ title: `${series} – Tome ${n}`, series, volume: n, kind: ref.kind || 'manga', authors: ref.authors || '', status: 'wish', reading: 'to_read', current_page: 0 });
  toast(`Tome ${n} ajouté aux envies`);
}

function shareUrl() {
  const u = RemoteStore.profile?.username;
  return u ? location.origin + location.pathname + '?u=' + encodeURIComponent(u) : '';
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Lien copié'); }
  catch { toast(text, 6000); }
}

/* ---------------- Fiche livre ---------------- */
let editing = null;
function openBook(b, prefill = {}) {
  editing = b || null;
  const d = $('#dlgBook'), f = $('#bookForm');
  f.reset();
  const v = { status: 'owned', kind: 'manga', reading: 'to_read', current_page: 0, ...(b || {}), ...prefill };
  for (const [k, val] of Object.entries(v)) {
    const el = f.elements[k];
    if (!el) continue;
    if (el instanceof RadioNodeList) { for (const r of el) r.checked = r.value === val; }
    else el.value = val ?? '';
  }
  $('#bookH').textContent = S.readonly ? label(v) : b ? 'Modifier' : 'Nouveau livre';
  $('#bookCover').innerHTML = cover(v);
  $('#bookFs').disabled = S.readonly;
  $('#btnDelete').hidden = !b || S.readonly;
  $('#btnSave').hidden = S.readonly;
  d.showModal();
  d.scrollTop = 0;
}

async function submitBook(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const num = k => { const v = fd.get(k); return v === '' || v === null ? null : Math.max(0, parseInt(v, 10) || 0); };
  const txt = k => (fd.get(k) || '').toString().trim();
  const b = {
    ...(editing || {}),
    status: fd.get('status'), kind: fd.get('kind'), title: txt('title'), authors: txt('authors'),
    series: txt('series') || null, volume: num('volume'), reading: fd.get('reading'),
    page_count: num('page_count'), current_page: num('current_page') || 0, note: txt('note') || null,
    isbn: normIsbn(txt('isbn')) || txt('isbn') || null, cover_url: txt('cover_url') || null
  };
  if (!b.title) { toast('Il faut un titre'); return; }
  if (b.reading === 'reading' && editing?.reading !== 'reading') b.last_read_at = nowISO();
  if (b.status === 'wish' && b.reading === 'reading') b.reading = 'to_read';
  try {
    await save(b);
    $('#dlgBook').close();
    toast(editing ? 'Enregistré' : b.status === 'wish' ? 'Ajouté aux envies' : 'Ajouté à ta collection');
  } catch {}
}

/* ---------------- Marque-page ---------------- */
let paging = null;
function openPage(b) {
  paging = b;
  const f = $('#pageForm');
  $('#pageH').textContent = label(b);
  f.elements.current_page.value = b.current_page || 0;
  f.elements.page_count.value = b.page_count || '';
  f.elements.note.value = b.note || '';
  $('#dlgPage').showModal();
}
function stepPage(n) {
  const el = $('#pageForm').elements.current_page;
  const max = +$('#pageForm').elements.page_count.value || Infinity;
  el.value = Math.min(max, Math.max(0, (+el.value || 0) + n));
}
async function submitPage(e, finish = false) {
  e?.preventDefault();
  const f = $('#pageForm');
  const pc = parseInt(f.elements.page_count.value, 10) || null;
  let cp = parseInt(f.elements.current_page.value, 10) || 0;
  let reading = 'reading';
  if (finish || (pc && cp >= pc)) { reading = 'read'; if (pc) cp = pc; }
  try {
    await save({ ...paging, current_page: cp, page_count: pc, note: f.elements.note.value.trim() || null, reading, last_read_at: nowISO() });
    $('#dlgPage').close();
    toast(reading === 'read' ? 'Lecture terminée, bravo !' : `Marque-page posé p. ${cp}`);
  } catch {}
}

/* ---------------- ISBN & recherche ---------------- */
function normIsbn(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (s.length === 13 && /^97[89]\d{10}$/.test(s)) {
    let sum = 0; for (let i = 0; i < 12; i++) sum += +s[i] * (i % 2 ? 3 : 1);
    return (10 - sum % 10) % 10 === +s[12] ? s : null;
  }
  if (s.length === 10 && /^\d{9}[\dX]$/.test(s)) {
    let sum = 0; for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : +s[i]) * (10 - i);
    if (sum % 11) return null;
    const b = '978' + s.slice(0, 9); let t = 0;
    for (let i = 0; i < 12; i++) t += +b[i] * (i % 2 ? 3 : 1);
    return b + ((10 - t % 10) % 10);
  }
  return null;
}

function guessSeries(title) {
  const t = (title || '').trim();
  let m = t.match(/^(.*?)[\s,.:–—-]*\b(?:tome|t\.?|vol\.?|volume|n°|#)\s*(\d{1,3})\b(.*)$/i);
  if (m && m[1].trim().length > 1) return { series: m[1].trim().replace(/[\s,.:–—-]+$/, ''), volume: +m[2] };
  m = t.match(/^(.{2,}?)\s+(\d{1,3})$/);
  if (m) return { series: m[1].trim().replace(/[\s,.:–—-]+$/, ''), volume: +m[2] };
  return {};
}

async function getJSON(url) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  finally { clearTimeout(tm); }
}

async function lookupISBN(isbn) {
  let r = null;
  try {
    const j = await getJSON(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`);
    const v = j.items?.[0]?.volumeInfo;
    if (v) {
      const img = v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail || '';
      r = { title: v.title + (v.subtitle && !/^\d+$/.test(v.subtitle) ? ' – ' + v.subtitle : ''), authors: (v.authors || []).join(', '),
        page_count: v.pageCount || null, cover_url: img ? img.replace(/^http:/, 'https:').replace('&edge=curl', '') : null,
        _cat: (v.categories || []).join(' '), _vol: v.subtitle && /^\d+$/.test(v.subtitle) ? +v.subtitle : null };
    }
  } catch (e) { console.warn('Google Books', e); }
  if (!r || !r.cover_url || !r.page_count) {
    try {
      const j = await getJSON(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
      const d = j['ISBN:' + isbn];
      if (d) {
        r = r || { title: d.title + (d.subtitle ? ' – ' + d.subtitle : ''), authors: (d.authors || []).map(a => a.name).join(', '), _cat: (d.subjects || []).map(s => s.name).join(' ') };
        if (!r.page_count && d.number_of_pages) r.page_count = d.number_of_pages;
        if (!r.cover_url && d.cover) r.cover_url = (d.cover.large || d.cover.medium || '').replace(/^http:/, 'https:');
      }
    } catch (e) { console.warn('Open Library', e); }
  }
  if (!r) return null;
  const g = guessSeries(r.title);
  if (!g.volume && r._vol) { g.series = r.title.replace(/\s*–\s*\d+$/, ''); g.volume = r._vol; }
  const manga = !!g.volume || /manga|comics|graphic|bande dessin/i.test(r._cat || '');
  delete r._cat; delete r._vol;
  return { ...r, ...g, kind: manga ? 'manga' : 'livre' };
}

async function handleIsbn(isbn) {
  const ex = S.books.find(b => b.isbn === isbn);
  if (ex) { toast(ex.status === 'owned' ? 'Déjà dans ta collection' : 'Déjà dans tes envies'); openBook(ex); return; }
  toast('Recherche du livre…', 9000);
  const info = await lookupISBN(isbn);
  toast(info ? 'Trouvé : ' + info.title : 'Livre introuvable, complète la fiche', 3000);
  openBook(null, { isbn, status: S.tab === 'envies' ? 'wish' : 'owned', reading: 'to_read', kind: 'manga', ...(info || {}) });
}

/* ---------------- Scanner ---------------- */
const Scanner = {
  stream: null, timer: null, reader: null, done: false,
  async start(onCode) {
    this.done = false;
    const video = $('#scanVideo');
    const hit = code => { if (this.done) return; this.done = true; this.stop(); onCode(code); };
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('caméra non disponible sur ce navigateur');
    let native = false;
    if ('BarcodeDetector' in window) {
      try { native = (await BarcodeDetector.getSupportedFormats()).includes('ean_13'); } catch {}
    }
    if (native) {
      const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = this.stream; await video.play();
      const loop = async () => {
        if (!this.stream || this.done) return;
        try {
          const res = await det.detect(video);
          const c = res.map(x => x.rawValue).find(v => normIsbn(v)) || res.map(x => x.rawValue).find(v => /^\d{8,13}$/.test(v));
          if (c) return hit(c);
        } catch {}
        this.timer = setTimeout(loop, 120);
      };
      loop();
      return;
    }
    if (!window.ZXing) await loadScript(ZXING_JS);
    const hints = new Map();
    hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8, ZXing.BarcodeFormat.UPC_A]);
    this.reader = new ZXing.BrowserMultiFormatReader(hints, 200);
    await this.reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, video, res => { if (res) hit(res.getText()); });
  },
  stop() {
    clearTimeout(this.timer);
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.reader) { try { this.reader.reset(); } catch {} this.reader = null; }
    const v = $('#scanVideo'); if (v) v.srcObject = null;
  }
};

async function openScanner() {
  $('#scanMsg').textContent = 'Vise le code-barres au dos du livre';
  $('#dlgScan').showModal();
  try {
    await Scanner.start(code => {
      try { navigator.vibrate?.(60); } catch {}
      $('#dlgScan').close();
      const isbn = normIsbn(code);
      if (!isbn) { toast('Ce code n’est pas un ISBN : ' + code, 3500); return; }
      handleIsbn(isbn);
    });
  } catch (err) {
    $('#scanMsg').textContent = err?.name === 'NotAllowedError'
      ? 'Accès à la caméra refusé. Autorise-le dans les réglages du navigateur, ou tape l’ISBN.'
      : 'Caméra indisponible (' + (err?.message || err) + '). Tape l’ISBN.';
  }
}

/* ---------------- Réglages ---------------- */
function openSettings() {
  const nB = owned().length, nR = owned().filter(b => b.reading === 'read').length, nW = wishes().length;
  let h = `<div class="set"><div class="stats">
      <div><b>${nB}</b><span>dans la collection</span></div><div><b>${nR}</b><span>lus</span></div><div><b>${nW}</b><span>envies</span></div>
    </div></div>`;
  if (REMOTE) {
    const p = RemoteStore.profile || {};
    h += `<div class="set"><h3>Partage</h3>
      <p>Un lien public, en lecture seule, pour montrer ta collection et tes envies. Personne ne peut rien modifier.</p>
      <label>Ton nom de partage (lettres minuscules, chiffres, tirets)<input id="shUser" value="${esc(p.username || '')}" placeholder="ex. victorien" autocomplete="off" autocapitalize="none"></label>
      <label>Nom affiché<input id="shName" value="${esc(p.display_name || '')}" placeholder="ex. Victorien"></label>
      <label class="switch">Collection visible par lien<input id="shPublic" type="checkbox" ${p.is_public ? 'checked' : ''}></label>
      <button class="btn" id="btnSaveShare">Enregistrer le partage</button>
      ${p.is_public && p.username ? `<div class="link-box"><code>${esc(shareUrl())}</code><button class="btn sm ghost" data-act="copyshare">Copier</button></div>` : ''}
    </div>
    <div class="set"><h3>Compte</h3><p>Connecté avec ${esc(RemoteStore.user?.email || '')}. Tes données sont synchronisées sur tous tes appareils.</p>
      <button class="btn ghost" id="btnLogout">Se déconnecter</button></div>`;
  } else {
    h += `<div class="set"><h3>Mode local</h3><p>Tes livres sont enregistrés sur cet appareil seulement. Pour la synchro entre appareils et le lien de partage, ajoute ta base Supabase dans <b>config.js</b> (voir le guide), puis importe ta sauvegarde.</p></div>`;
  }
  h += `<div class="set"><h3>Sauvegarde</h3><p>Exporte tout dans un fichier, ou réimporte une sauvegarde (les livres déjà présents sont mis à jour, pas dupliqués).</p>
    <div class="chips"><button class="btn ghost sm" id="btnExport">Exporter</button>
    <label class="btn ghost sm" style="display:inline-flex">Importer<input id="fileImport" type="file" accept="application/json,.json" hidden></label></div></div>`;
  $('#settingsBody').innerHTML = h;
  $('#dlgSettings').showModal();
}

async function saveShare() {
  const username = $('#shUser').value.trim().toLowerCase();
  const display_name = $('#shName').value.trim() || null;
  const is_public = $('#shPublic').checked;
  if (username && !/^[a-z0-9-]{3,30}$/.test(username)) { toast('Nom de partage : 3 à 30 lettres minuscules, chiffres ou tirets', 4000); return; }
  if (is_public && !username) { toast('Choisis d’abord un nom de partage'); return; }
  try {
    await RemoteStore.saveProfile({ username: username || null, display_name, is_public });
    toast(is_public ? 'Partage activé' : 'Partage enregistré');
    openSettings();
    render();
  } catch (err) {
    toast(err.code === '23505' ? 'Ce nom de partage est déjà pris' : 'Erreur : ' + err.message, 4000);
  }
}

function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'marque-page', version: 1, exported_at: nowISO(), books: S.books.map(pick), series: S.series.map(s => ({ name: s.name, total_volumes: s.total_volumes })) }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `marque-page-${new Date().toLocaleDateString('fr-BE').replace(/\//g, '-')}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function importData(file) {
  try {
    const d = JSON.parse(await file.text());
    if (!Array.isArray(d.books)) throw new Error('fichier non reconnu');
    toast('Import en cours…', 20000);
    let n = 0;
    for (const b of d.books) { if (b && b.title) { await store.saveBook(pick(b)); n++; } }
    for (const s of d.series || []) if (s?.name) await store.saveSeries({ name: s.name, total_volumes: s.total_volumes ?? null });
    await loadData();
    toast(`${n} livre${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}`);
  } catch (err) { toast('Import impossible : ' + (err.message || err), 4000); }
}

/* ---------------- Connexion ---------------- */
function showAuth(msg = '') {
  $('#auth').hidden = false;
  $('#authMsg').textContent = msg;
}
async function authSubmit(e, signup = false) {
  e?.preventDefault();
  const f = $('#authForm');
  if (!f.reportValidity()) return;
  const email = f.elements.email.value.trim(), pw = f.elements.password.value;
  $('#authMsg').textContent = '…';
  try {
    if (signup) {
      const logged = await RemoteStore.signUp(email, pw);
      if (!logged) { $('#authMsg').textContent = 'Compte créé. Confirme ton adresse avec le mail reçu, puis reviens te connecter ici.'; return; }
    } else await RemoteStore.signIn(email, pw);
    $('#auth').hidden = true;
    await loadData();
  } catch (err) {
    const m = err.message || String(err);
    $('#authMsg').textContent = /invalid login/i.test(m) ? 'E-mail ou mot de passe incorrect.'
      : /not confirmed/i.test(m) ? 'Adresse pas encore confirmée : ouvre le mail de confirmation.'
      : /already registered/i.test(m) ? 'Ce compte existe déjà : connecte-toi.' : m;
  }
}

/* ---------------- Démarrage ---------------- */
async function loadData() {
  $('#view').innerHTML = '<p class="loading">Chargement…</p>';
  try { const d = await store.all(); S.books = d.books || []; S.series = d.series || []; }
  catch (err) { console.error(err); toast('Chargement impossible : ' + (err.message || err), 5000); }
  render();
}

function bind() {
  document.addEventListener('click', async e => {
    const closer = e.target.closest('[data-close]');
    if (closer) { closer.closest('dialog').close(); return; }
    const el = e.target.closest('[data-act]'); if (!el) return;
    const b = el.dataset.id ? S.books.find(x => x.id === el.dataset.id) : null;
    switch (el.dataset.act) {
      case 'open': if (b) openBook(b); break;
      case 'page': if (b) openPage(b); break;
      case 'done': if (b) { await save({ ...b, reading: 'read', current_page: b.page_count || b.current_page, last_read_at: nowISO() }); toast('Lecture terminée, bravo !'); } break;
      case 'start': if (b) { await save({ ...b, reading: 'reading', last_read_at: nowISO() }); S.tab = 'lectures'; render(); openPage(S.books.find(x => x.id === b.id)); } break;
      case 'bought': if (b) { await save({ ...b, status: 'owned' }); toast('Rangé dans ta collection'); } break;
      case 'wishvol': await addWishVolume(el.dataset.series, +el.dataset.n); break;
      case 'filter': S.filter = el.dataset.f; render(); break;
      case 'copyshare': copy(shareUrl()); break;
    }
  });
  $$('.tabs button').forEach(t => t.addEventListener('click', () => { S.tab = t.dataset.tab; lsSet('mp_tab', S.tab); render(); scrollTo(0, 0); }));
  $('#view').addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; $('#colList').innerHTML = colList(); } });
  $('#view').addEventListener('change', async e => {
    const name = e.target.dataset.total; if (name === undefined) return;
    const n = parseInt(e.target.value, 10); const total_volumes = n > 0 ? n : null;
    try {
      await store.saveSeries({ name, total_volumes });
      const i = S.series.findIndex(s => s.name === name);
      if (i < 0) S.series.push({ name, total_volumes }); else S.series[i].total_volumes = total_volumes;
      render();
    } catch (err) { toast('Erreur : ' + err.message); }
  });
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);

  $('#fab').addEventListener('click', openScanner);
  $('#dlgScan').addEventListener('close', () => Scanner.stop());
  $('#btnTypeIsbn').addEventListener('click', () => { $('#dlgScan').close(); $('#isbnForm').reset(); $('#dlgIsbn').showModal(); });
  $('#btnManual').addEventListener('click', () => { $('#dlgScan').close(); openBook(null, { status: S.tab === 'envies' ? 'wish' : 'owned' }); });
  $('#isbnForm').addEventListener('submit', e => {
    e.preventDefault();
    const isbn = normIsbn(e.target.elements.isbn.value);
    if (!isbn) { toast('ISBN invalide : vérifie les chiffres'); return; }
    $('#dlgIsbn').close(); handleIsbn(isbn);
  });
  $('#bookForm').addEventListener('submit', submitBook);
  $('#bookForm').elements.cover_url.addEventListener('change', e => { $('#bookCover').innerHTML = cover({ title: $('#bookForm').elements.title.value, cover_url: e.target.value }); });
  $('#btnDelete').addEventListener('click', async () => {
    if (!editing) return;
    const btn = $('#btnDelete');
    if (btn.dataset.confirm !== '1') { btn.dataset.confirm = '1'; btn.textContent = 'Confirmer ?'; setTimeout(() => { btn.dataset.confirm = ''; btn.textContent = 'Supprimer'; }, 3000); return; }
    btn.dataset.confirm = ''; btn.textContent = 'Supprimer';
    try { await store.deleteBook(editing.id); S.books = S.books.filter(x => x.id !== editing.id); $('#dlgBook').close(); render(); toast('Supprimé'); }
    catch (err) { toast('Erreur : ' + err.message); }
  });
  $('#pageForm').addEventListener('submit', e => submitPage(e));
  $('#pageForm').addEventListener('click', e => { const s = e.target.closest('[data-step]'); if (s) stepPage(+s.dataset.step); });
  $('#btnFinish').addEventListener('click', () => submitPage(null, true));
  $('#btnSettings').addEventListener('click', openSettings);
  $('#dlgSettings').addEventListener('click', async e => {
    if (e.target.id === 'btnSaveShare') saveShare();
    if (e.target.id === 'btnExport') exportData();
    if (e.target.id === 'btnLogout') { await RemoteStore.signOut(); $('#dlgSettings').close(); S.books = []; S.series = []; render(); showAuth(); }
  });
  $('#dlgSettings').addEventListener('change', e => { if (e.target.id === 'fileImport' && e.target.files[0]) { $('#dlgSettings').close(); importData(e.target.files[0]); } });
  $('#authForm').addEventListener('submit', e => authSubmit(e));
  $('#btnSignup').addEventListener('click', () => authSubmit(null, true));
  // fermer une feuille en touchant le fond
  $$('dialog.sheet').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
}

async function boot() {
  bind();
  if (shareName) {
    S.readonly = true;
    document.body.classList.add('readonly');
    if (S.tab === 'lectures') S.tab = 'collection';
    if (!REMOTE) { $('#view').innerHTML = empty('Partage indisponible', 'Cette application n’est pas encore reliée à sa base de données.'); return; }
    try {
      await loadScript(SUPABASE_JS);
      store = RemoteStore;
      RemoteStore.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: false } });
      const d = await RemoteStore.publicData(shareName);
      if (!d) { $('#view').innerHTML = empty('Collection introuvable', 'Ce lien n’existe pas ou la collection n’est plus partagée.'); return; }
      S.books = d.books; S.series = d.series;
      const who = d.profile.display_name || d.profile.username;
      $('#appTitle').textContent = `Biblio de ${who}`;
      document.title = `Bibliothèque de ${who}`;
      render();
    } catch (err) { $('#view').innerHTML = empty('Chargement impossible', err.message || String(err)); }
    return;
  }
  if (REMOTE) {
    try { await loadScript(SUPABASE_JS); }
    catch { $('#view').innerHTML = empty('Hors ligne', 'Impossible de joindre le serveur. Vérifie ta connexion et relance l’app.'); return; }
    store = RemoteStore;
    let logged = false;
    try { logged = await RemoteStore.init(); } catch (err) { console.error(err); }
    if (!logged) { $('#view').innerHTML = ''; showAuth(); return; }
  }
  await loadData();
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
}
