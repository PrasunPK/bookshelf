/* Bookshelf: a private, offline-first catalog of physical books.
   Books live in the owner's Firestore library, with a full copy in this browser's IndexedDB. */
'use strict';
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Library catalogues romanise Indian titles with accent marks (Tārānātha, Bandyopādhyāẏa).
// Turn those into plain letters; text in other scripts (e.g. Bengali) is left untouched.
const plain = v => Array.isArray(v) ? v.map(plain) : typeof v === 'string'
  ? v.normalize('NFD').replace(/([A-Za-z])[\u0300-\u036f]+/g, '$1').normalize('NFC') : v;
const PLAIN_FIELDS = ['title', 'subtitle', 'authors', 'publisher'];
// ---- Indian scripts: library catalogues romanise titles (ALA-LC: Tārānātha, Bandyopādhyāẏa).
// Turn those back into the book's own script, and make an English-letter copy of native text for search.
const INDIC_RE = /[\u0900-\u0DFF]/;
const SCRIPT_OF = { bn: 0x0980, as: 0x0980, hi: 0x0900, mr: 0x0900, sa: 0x0900, ne: 0x0900, mai: 0x0900, gu: 0x0A80, or: 0x0B00 };
const LANG_NAME = { bn: 'Bengali', as: 'Assamese', hi: 'Hindi', mr: 'Marathi', sa: 'Sanskrit', ne: 'Nepali', mai: 'Maithili', gu: 'Gujarati', or: 'Odia', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', ur: 'Urdu' };
const LANG_CODE = Object.fromEntries(Object.entries(LANG_NAME).map(([k, v]) => [v.toLowerCase(), k]));
const langCode = l => { l = String(l || '').trim().toLowerCase(); return SCRIPT_OF[l] ? l : LANG_CODE[l] || l; };
// offsets inside a Unicode Indic block (the blocks share one layout)
const CONS = { k: 0x15, kh: 0x16, g: 0x17, gh: 0x18, 'ṅ': 0x19, c: 0x1A, ch: 0x1B, j: 0x1C, jh: 0x1D, 'ñ': 0x1E,
  'ṭ': 0x1F, 'ṭh': 0x20, 'ḍ': 0x21, 'ḍh': 0x22, 'ṇ': 0x23, t: 0x24, th: 0x25, d: 0x26, dh: 0x27, n: 0x28,
  p: 0x2A, ph: 0x2B, b: 0x2C, bh: 0x2D, m: 0x2E, y: 0x2F, r: 0x30, l: 0x32, 'ḷ': 0x33, v: 0x35, w: 0x35,
  'ś': 0x36, 'ṣ': 0x37, sh: 0x37, s: 0x38, h: 0x39, 'ṛ': 0x5C, 'ṛh': 0x5D, 'ẏ': 0x5F, 'ṯ': 0x4E };
const VOW = { a: [0x05, 0], 'ā': [0x06, 0x3E], i: [0x07, 0x3F], 'ī': [0x08, 0x40], u: [0x09, 0x41], 'ū': [0x0A, 0x42],
  'r̥': [0x0B, 0x43], 'ṝ': [0x0B, 0x43], e: [0x0F, 0x47], 'ē': [0x0F, 0x47], ai: [0x10, 0x48], o: [0x13, 0x4B], 'ō': [0x13, 0x4B], au: [0x14, 0x4C] };
const MARK = { 'ṃ': 0x02, 'ṁ': 0x02, 'm̐': 0x01, '\u0303': 0x01, 'ḥ': 0x03 };
const TOKENS = [...Object.keys(CONS), ...Object.keys(VOW), ...Object.keys(MARK)].sort((x, y) => y.length - x.length);
const KEEP = new Set(['vol', 'volume', 'part', 'pt', 'no', 'ed', 'edn', 'edition', 'and', 'the', 'of', 'in', 'by', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii']);
function wordToScript(w, base, lang) {
  const lw = w.toLowerCase();
  if (KEEP.has(lw) || /[fqxz]/.test(lw)) return w;
  let out = '', i = 0, afterCons = false;
  const ch = o => {
    if (base === 0x0980) { if (o === 0x35) o = lang === 'as' ? 0xF1 : 0x2C; if (o === 0x30 && lang === 'as') o = 0xF0; if (o === 0x4E) return '\u09CE'; }
    else if (o === 0x4E) o = 0x24;
    if (o === 0x5F && base === 0x0B00) o = 0x5F;
    if (o === 0x5F && base !== 0x0980 && base !== 0x0B00) o = 0x2F;
    return String.fromCharCode(base + o);
  };
  while (i < lw.length) {
    const tok = TOKENS.find(t => lw.startsWith(t, i));
    if (!tok) { if (/[a-z]/.test(lw[i])) return w; out += lw[i]; i++; afterCons = false; continue; }
    i += tok.length;
    if (CONS[tok] != null) {
      if (afterCons) out += ch(0x4D);
      out += ch(CONS[tok]); afterCons = CONS[tok] !== 0x4E;
    } else if (VOW[tok]) {
      out += afterCons ? (VOW[tok][1] ? ch(VOW[tok][1]) : '') : ch(VOW[tok][0]); afterCons = false;
    } else { out += ch(MARK[tok]); afterCons = false; }
  }
  return out;
}
// Romanised -> native script. Returns '' when it can't be done safely.
function toScript(s, lang) {
  lang = langCode(lang); const base = SCRIPT_OF[lang];
  if (!base || typeof s !== 'string' || !s || INDIC_RE.test(s)) return '';
  s = s.normalize('NFC').replace(/[ãĩũẽõ]/g, c => c.normalize('NFD'));
  return s.replace(/[\p{L}\p{M}]+/gu, w => wordToScript(w, base, lang)).normalize('NFC');
}
// Native script -> plain English letters (for searching "taranath" and finding তারানাথ).
const LAT_CONS = Object.fromEntries(Object.entries(CONS).filter(([k]) => !['w', 'sh', 'ẏ', 'ṯ', 'ṛ', 'ṛh'].includes(k)).map(([k, o]) => [o, k]));
Object.assign(LAT_CONS, { 0x36: 'sh', 0x37: 'sh', 0x1A: 'ch', 0x1B: 'chh', 0x5C: 'r', 0x5D: 'rh', 0x5F: 'y', 0xF0: 'r', 0xF1: 'w', 0x4E: 't', 0x59: 'k', 0x5A: 'kh', 0x5B: 'g', 0x5E: 'f' });
const LAT_IND = {}, LAT_SIGN = {};
for (const [k, [ind, sign]] of Object.entries(VOW)) { if (!(ind in LAT_IND) || k.length < LAT_IND[ind].length) LAT_IND[ind] = k; if (sign && !(sign in LAT_SIGN)) LAT_SIGN[sign] = k; }
function toLatin(s) {
  if (typeof s !== 'string' || !INDIC_RE.test(s)) return '';
  s = s.normalize('NFC'); let out = '';
  const cp = [...s];
  for (let i = 0; i < cp.length; i++) {
    const c = cp[i].codePointAt(0);
    if (c < 0x0900 || c > 0x0DFF) { out += cp[i]; continue; }
    const o = (c - 0x0900) % 0x80;
    let nk = false;
    if (cp[i + 1] && (cp[i + 1].codePointAt(0) - 0x0900) % 0x80 === 0x3C) { i++; nk = true; } // nukta
    if (LAT_CONS[o] != null) {
      out += nk && o === 0x21 ? 'r' : nk && o === 0x22 ? 'rh' : LAT_CONS[o];
      const n = cp[i + 1] ? (cp[i + 1].codePointAt(0) - 0x0900) % 0x80 : -1;
      const nIndic = cp[i + 1] && INDIC_RE.test(cp[i + 1]);
      if (!nIndic || (n !== 0x4D && !(n in LAT_SIGN))) out += 'a';
    } else if (o in LAT_SIGN) out += LAT_SIGN[o];
    else if (o in LAT_IND) out += LAT_IND[o];
    else if (o === 0x02 || o === 0x19) out += 'ng';
    else if (o === 0x01) out += 'n';
    else if (o === 0x03) out += 'h';
    else if (o >= 0x66 && o <= 0x6F) out += String(o - 0x66);
  }
  return plain(out);
}
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const STATUSES = [['', 'All'], ['unread', 'Unread'], ['reading', 'Reading'], ['read', 'Read'], ['lent', 'Lent out'], ['wishlist', 'Wishlist']];
const STATUS_LABEL = Object.fromEntries(STATUSES);
const PAGE = 120;

/* ---------- Modals ----------
   Plain fixed-position layers instead of <dialog>: iPhone Safari placed dialogs off-screen. */
let modalZ = 0;
for (const m of document.querySelectorAll('.modal')) {
  Object.defineProperty(m, 'open', { get() { return !this.hidden; } });
  m.showModal = () => {
    m.hidden = false; m.style.zIndex = 90 + (++modalZ); document.body.classList.add('noscroll');
    const body = m.querySelector('.sheetbody'); if (body) body.scrollTop = 0;
  };
  m.close = () => {
    m.hidden = true;
    if (!document.querySelector('.modal:not([hidden])') && $('scanDlg').hidden) document.body.classList.remove('noscroll');
  };
}
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = [...document.querySelectorAll('.modal:not([hidden])')].sort((a, b) => b.style.zIndex - a.style.zIndex)[0];
  if (open && open.id !== 'editDlg') open.id === 'confirmDlg' ? $('confirmNo').click() : open.close();
});

/* ---------- IndexedDB ---------- */
const db = {
  _p: null,
  open() {
    return this._p ??= new Promise((res, rej) => {
      const r = indexedDB.open('bookshelf', 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore('books', { keyPath: 'id' });
        s.createIndex('isbn', 'isbn');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const t = d.transaction('books', mode), s = t.objectStore('books');
      let out; const r = fn(s);
      if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error);
    });
  },
  all() { return this.tx('readonly', s => s.getAll()); },
  put(b) { return this.tx('readwrite', s => s.put(b)); },
  del(id) { return this.tx('readwrite', s => s.delete(id)); },
  clear() { return this.tx('readwrite', s => s.clear()); },
  putMany(list) { return this.tx('readwrite', s => { list.forEach(b => s.put(b)); }); }
};

/* ---------- State ---------- */
let books = [];
const urls = new Map();           // id -> object URL for cover blob
let shown = PAGE;
const ui = { q: '', status: '', shelf: '', sort: ls.get('sort', 'added'), view: ls.get('view', 'grid') };

function coverURL(b) {
  if (b.cover instanceof Blob) {
    let u = urls.get(b.id);
    if (!u) { u = URL.createObjectURL(b.cover); urls.set(b.id, u); }
    return u;
  }
  return b.coverUrl || '';
}
function dropURL(id) { const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id); } }
function indexBook(b) {
  const lat = [b.title, b.subtitle, (b.authors || []).join(' '), b.publisher].map(toLatin).join(' ');
  b._s = norm([b.title, b.subtitle, (b.authors || []).join(' '), b.isbn, b.isbn10, b.publisher, b.year, lat,
    b.latin?.title, (b.latin?.authors || []).join(' '),
    (b.tags || []).join(' '), (b.categories || []).join(' '), b.shelf, b.notes, b.lentTo, STATUS_LABEL[b.status]].join(' | '));
  return b;
}
const authorStr = b => (b.authors || []).join(', ');
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* ---------- Rendering ---------- */
function filtered() {
  const terms = norm(ui.q).split(/\s+/).filter(Boolean);
  let out = books.filter(b =>
    (!ui.status || b.status === ui.status) &&
    (!ui.shelf || (b.shelf || '') === ui.shelf) &&
    terms.every(t => b._s.includes(t)));
  const by = {
    added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    title: (a, b) => norm(a.title).localeCompare(norm(b.title)),
    author: (a, b) => norm(lastName(a)).localeCompare(norm(lastName(b))) || norm(a.title).localeCompare(norm(b.title)),
    year: (a, b) => (parseInt(b.year) || 0) - (parseInt(a.year) || 0),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0)
  }[ui.sort];
  return out.sort(by);
}
function lastName(b) { const a = (b.authors || [])[0] || '~'; return a.trim().split(/\s+/).pop(); }

// A cloth-bound placeholder book: spine, embossed frame, title plate, ornament, author.
function phHTML(title, author, empty) {
  return `<div class="ph${empty ? ' none' : ''}" style="--h:${hue(title || '')}"><i class="spine"></i><i class="frame"></i>` +
    `<span>${esc(title || 'No cover yet')}</span><b class="orn">❦</b><small>${esc(author || '')}</small></div>`;
}
function coverHTML(b) {
  const u = coverURL(b);
  if (u) return `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" data-t="${esc(b.title)}" data-a="${esc((b.authors || [])[0] || '')}">`;
  return phHTML(b.title, (b.authors || [])[0]);
}
// A cover photo that isn't book-shaped (e.g. a wide or zoomed image from the internet) is shown whole,
// over a blurred copy of itself, instead of being cropped and looking blown up.
document.addEventListener('load', e => {
  const img = e.target, box = img.parentElement;
  if (img.tagName !== 'IMG' || img.classList.contains('blur') || !box?.classList.contains('cover') || !img.naturalWidth) return;
  const r = img.naturalWidth / img.naturalHeight;
  const off = r < 0.58 || r > 0.76;
  box.classList.toggle('fit', off);
  const old = box.querySelector('img.blur');
  if (off && !old) { const bg = document.createElement('img'); bg.className = 'blur'; bg.alt = ''; bg.src = img.src; box.prepend(bg); }
  else if (!off && old) old.remove();
}, true);
// a cover image that fails to load (offline, link gone) falls back to the placeholder book
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName === 'IMG' && !img.classList.contains('blur') && img.parentElement?.classList.contains('cover')) img.outerHTML = phHTML(img.dataset.t, img.dataset.a);
}, true);

function render() {
  const list = $('list'), items = filtered();
  list.className = ui.view;
  $('count').textContent = document.body.classList.contains('guest') ? `${acct().owner}’s library · ${books.length} book${books.length === 1 ? '' : 's'}`
    : books.length ? `${books.length} book${books.length > 1 ? 's' : ''} on your shelf` : 'Read • Organize • Enjoy';
  $('empty').hidden = books.length > 0;
  const login = needsLogin(), view = readOnly();
  document.body.classList.toggle('login', login);
  $('emptyTitle').innerHTML = login ? 'Your books, <em>everywhere.</em>' : 'Your shelf is <em>empty.</em>';
  $('emptyText').innerHTML = login ? (cloud.denied ? `<b>${esc(cloud.denied)}</b> has not been invited to this library. Ask the owner to invite this exact address, or sign in with another account.`
    : 'Sign in with Google to open your library. You stay signed in on this device.')
    : view ? 'The owner has not added any books yet.' : 'Tap <b>Scan</b> to add a book by its barcode, or <b>Add</b> to type it in.';
  document.body.classList.toggle('is-empty', !books.length);
  const slice = items.slice(0, shown);
  list.innerHTML = slice.map(b => `
    <button class="book" data-id="${esc(b.id)}">
      <div class="cover">${coverHTML(b)}${b.status && b.status !== 'unread' ? `<span class="badge ${esc(b.status)}">${esc(STATUS_LABEL[b.status])}</span>` : ''}</div>
      <div>
        <div class="t">${esc(b.title || 'Untitled')}</div>
        <div class="a">${esc(authorStr(b))}</div>
        <div class="meta">${esc([b.year, b.shelf, STATUS_LABEL[b.status]].filter(Boolean).join(' · '))}</div>
      </div>
    </button>`).join('') +
    (items.length > shown ? `<button class="btn more" id="moreBtn">Show ${Math.min(PAGE, items.length - shown)} more of ${items.length - shown}</button>` : '') +
    (books.length && !items.length ? `<p class="empty" style="grid-column:1/-1">No books match “${esc(ui.q)}”.</p>` : '');
  renderChips();
}

const ICON = { '': 'grid', unread: 'unread', reading: 'reading', read: 'check', lent: 'lent', wishlist: 'heart' };
const SIDE_ICON = { ...ICON, '': 'grid', read: 'read' };
const ico = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
function renderChips() {
  const counts = {}; books.forEach(b => counts[b.status] = (counts[b.status] || 0) + 1);
  $('chips').innerHTML = STATUSES.map(([k, l]) =>
    `<button class="chip" data-status="${k}" aria-pressed="${ui.status === k}">${k ? ico(ICON[k]) : ''}${l}${k ? ` <span class="n">${counts[k] || 0}</span>` : ''}</button>`).join('');
  $('sidenav').innerHTML = STATUSES.map(([k, l]) =>
    `<button class="snav" data-status="${k}" aria-pressed="${ui.status === k}">${ico(SIDE_ICON[k])}<span>${k ? l : 'All Books'}</span><b class="cnt">${k ? counts[k] || 0 : books.length}</b></button>`).join('');
  const shelves = [...new Set(books.map(b => b.shelf).filter(Boolean))].sort();
  const sf = $('shelfFilter');
  sf.innerHTML = `<option value="">All shelves</option>` + shelves.map(s => `<option ${s === ui.shelf ? 'selected' : ''}>${esc(s)}</option>`).join('');
  $('shelfList').innerHTML = shelves.map(s => `<option value="${esc(s)}">`).join('');
  $('viewToggle').innerHTML = ico(ui.view === 'grid' ? 'list' : 'grid');
}

/* ---------- Theme + profile ---------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('themeToggle').innerHTML = ico(t === 'dark' ? 'sun' : 'moon');
  $('themeColor').content = t === 'dark' ? '#12111c' : '#f6f4fb';
}
function applyName() {
  const n = ls.get('name', '').trim();
  $('avatar').innerHTML = n ? esc(n[0].toUpperCase()) : ico('user');
}

/* ---------- Toast / confirm ---------- */
let toastT;
function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}
function confirmBox(text, yes = 'Yes') {
  return new Promise(res => {
    const d = $('confirmDlg'); $('confirmText').textContent = text; $('confirmYes').textContent = yes;
    const done = v => { d.close(); $('confirmYes').onclick = $('confirmNo').onclick = null; res(v); };
    $('confirmYes').onclick = () => done(true); $('confirmNo').onclick = () => done(false);
    d.showModal();
  });
}

/* ---------- ISBN helpers ---------- */
function cleanIsbn(s) { return String(s || '').toUpperCase().replace(/[^0-9X]/g, ''); }
function isbn10to13(i) {
  const core = '978' + i.slice(0, 9); let sum = 0;
  for (let k = 0; k < 12; k++) sum += +core[k] * (k % 2 ? 3 : 1);
  return core + ((10 - sum % 10) % 10);
}
function isbn13to10(i) {
  if (!i.startsWith('978')) return '';
  const core = i.slice(3, 12); let sum = 0;
  for (let k = 0; k < 9; k++) sum += +core[k] * (10 - k);
  const c = (11 - sum % 11) % 11; return core + (c === 10 ? 'X' : c);
}
function validEan13(i) {
  if (!/^\d{13}$/.test(i)) return false; let s = 0;
  for (let k = 0; k < 12; k++) s += +i[k] * (k % 2 ? 3 : 1);
  return (10 - s % 10) % 10 === +i[12];
}
function toIsbn13(raw) {
  const i = cleanIsbn(raw);
  if (i.length === 10) return isbn10to13(i);
  return i;
}

/* ---------- Online lookup (Open Library + Google Books) ---------- */
async function getJSON(url, ms = 9000, opt = {}) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal, ...opt }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
async function fromOpenLibrary(isbn) {
  const j = await getJSON(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  const d = j[`ISBN:${isbn}`]; if (!d) return null;
  let desc = '';
  try { // description lives on the work record
    const ed = await getJSON(`https://openlibrary.org/isbn/${isbn}.json`, 6000);
    const wk = ed.works?.[0]?.key;
    if (wk) { const w = await getJSON(`https://openlibrary.org${wk}.json`, 6000); desc = typeof w.description === 'string' ? w.description : (w.description?.value || ''); }
  } catch {}
  return {
    title: d.title, subtitle: d.subtitle, authors: (d.authors || []).map(a => a.name),
    publisher: d.publishers?.[0]?.name, year: (String(d.publish_date || '').match(/\d{4}/) || [])[0],
    pages: d.number_of_pages, categories: (d.subjects || []).slice(0, 6).map(s => s.name),
    description: desc, coverUrl: d.cover?.large || d.cover?.medium || ''
  };
}
// Google Books no longer answers without an API key (keyless quota is 0), so a free key is needed:
// either the site-wide one in config.js or one pasted in Settings on this device.
const googleKey = () => (ls.get('gkey', '') || window.BOOKSHELF_CONFIG?.googleBooksKey || '').trim();
let lookupNote = '';
async function fromGoogle(isbn) {
  const key = googleKey();
  if (!key) { lookupNote = 'nokey'; return null; }
  const base = `https://www.googleapis.com/books/v1/volumes?key=${encodeURIComponent(key)}&q=`;
  let j;
  try { j = await getJSON(base + 'isbn:' + isbn); }
  catch (e) { lookupNote = /HTTP (400|403|429)/.test(e.message) ? 'badkey' : 'neterr'; throw e; }
  if (!j.items?.length) j = await getJSON(base + isbn).catch(() => ({}));
  const v = j.items?.[0]?.volumeInfo; if (!v) return null;
  const img = v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail || '';
  return {
    title: v.title, subtitle: v.subtitle, authors: v.authors || [], publisher: v.publisher,
    year: (String(v.publishedDate || '').match(/\d{4}/) || [])[0], pages: v.pageCount,
    language: v.language, categories: v.categories || [], description: v.description || '',
    coverUrl: img ? img.replace(/^http:/, 'https:').replace('&edge=curl', '') : ''
  };
}
async function lookup(isbn) {
  lookupNote = '';
  const [ol, gb] = await Promise.allSettled([fromOpenLibrary(isbn), fromGoogle(isbn)]);
  const a = ol.value || {}, g = gb.value || {}, w = {};
  if (!ol.value && !gb.value) return null;
  const has = v => v && (!Array.isArray(v) || v.length);
  const pick = k => has(a[k]) ? a[k] : has(g[k]) ? g[k] : w[k];
  const r = {
    title: pick('title'), subtitle: pick('subtitle'), authors: pick('authors') || [],
    publisher: pick('publisher'), year: pick('year'), pages: pick('pages'), language: g.language || a.language,
    categories: pick('categories') || [],
    description: (g.description || '').length > (a.description || '').length ? g.description : a.description,
    coverCandidates: [a.coverUrl, g.coverUrl, `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`].filter(Boolean)
  };
  return nativeScript(r);
}
// Indian-language books: keep title and authors in the book's own script, with an English-letter copy for search.
const marked = s => /[\u0300-\u036f]/.test(String(s || '').normalize('NFD').replace(/[^A-Za-z\u0300-\u036f]/g, ''));
function nativeScript(r, w = {}) {
  const code = langCode(r.language) || (/[\u0980-\u09FF]/.test(w.title || '') ? 'bn' : /[\u0900-\u097F]/.test(w.title || '') ? 'hi' : '');
  if (code && LANG_NAME[code]) r.language = LANG_NAME[code];
  const romanTitle = INDIC_RE.test(r.title || '') ? '' : r.title, romanAuthors = (r.authors || []).filter(x => !INDIC_RE.test(x));
  const conv = SCRIPT_OF[code] && marked([r.title, ...(r.authors || [])].join(' '));
  const cv = v => conv && marked(v) ? toScript(v, code) || v : v;
  if (INDIC_RE.test(w.title || '') && w.title !== r.title) r.title = w.title;
  else r.title = cv(r.title);
  if (r.subtitle && !INDIC_RE.test(r.subtitle) && conv) r.subtitle = cv(r.subtitle);
  if (r.subtitle === r.title) r.subtitle = '';
  if ((w.authors || []).some(x => INDIC_RE.test(x))) r.authors = w.authors;
  else r.authors = (r.authors || []).map(cv);
  if (marked(r.publisher) && conv) r.publisher = cv(r.publisher);
  const latTitle = plain(w.latinTitle || romanTitle || ''), latAuthors = plain(w.latinAuthors?.length ? w.latinAuthors : romanAuthors);
  r.latin = INDIC_RE.test(r.title + (r.authors || []).join('')) ? { title: latTitle, authors: latAuthors } : null;
  return r;
}
// Try to download the cover so it works offline; fall back to remote URL.
async function fetchCover(cands) {
  for (const u of cands) {
    try {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 8000);
      const r = await fetch(u, { signal: c.signal }); clearTimeout(t);
      if (!r.ok) continue;
      const b = await r.blob();
      if (!b.type.startsWith('image/') || b.size < 1500) continue; // skip 1x1 placeholders
      return { blob: await shrink(b, 600, 0.8), url: '' };
    } catch {}
  }
  return { blob: null, url: cands.find(u => !/default=false/.test(u)) || '' };
}

/* ---------- Images ---------- */
async function shrink(file, max = 900, q = 0.82) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (s === 1 && file.size < 250000) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', q)) || file;
  } catch { return file; }
}

/* ---------- Add / edit ---------- */
let editing = null;      // book being edited (copy)
let draftCover = undefined; // Blob | null (removed) | undefined (unchanged)
let draftCoverUrl = '';
const F = ['isbn', 'title', 'subtitle', 'authors', 'publisher', 'year', 'pages', 'language', 'status', 'rating', 'lentTo', 'shelf', 'copies', 'tags', 'description', 'notes'];

function openEdit(b = null, preset = {}) {
  if (readOnly()) { toast('This shared library is view only'); return; }
  if (needsLogin()) { toast('Sign in first'); return; }
  editing = b ? { ...b } : { id: crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2), status: 'unread', copies: 1, addedAt: Date.now() };
  draftCover = undefined; draftCoverUrl = editing.coverUrl || '';
  const v = { ...editing, ...preset };
  for (const k of F) {
    const el = $('f_' + k); let val = v[k];
    if (Array.isArray(val)) val = val.join(', ');
    el.value = val ?? (k === 'status' ? 'unread' : k === 'rating' ? '0' : '');
  }
  if (preset.shelf == null && !b) $('f_shelf').value = ls.get('lastShelf', '');
  $('editTitle').textContent = b ? 'Edit book' : 'Add book';
  $('deleteBtn').hidden = !b; $('lookupMsg').textContent = '';
  updateLentRow(); updateCoverPreview();
  $('editDlg').showModal();
  if (!b && !preset.isbn) setTimeout(() => $('f_isbn').focus(), 50);
}
function updateLentRow() { $('lentRow').hidden = $('f_status').value !== 'lent'; }
function updateCoverPreview() {
  let src = '';
  if (draftCover instanceof Blob) src = URL.createObjectURL(draftCover);
  else if (draftCover === undefined && editing.cover instanceof Blob) src = coverURL(editing);
  else if (draftCover !== null && draftCoverUrl) src = draftCoverUrl;
  const t = $('f_title').value.trim(), a = $('f_authors').value.split(',')[0].trim();
  $('coverPreview').innerHTML = src ? `<img src="${esc(src)}" alt="Cover" data-t="${esc(t)}" data-a="${esc(a)}">` : phHTML(t, a, !t);
}
async function setCoverFile(file) {
  if (!file) return;
  draftCover = await shrink(file); updateCoverPreview();
}


function webSearchHint(isbn) {
  const a = document.createElement('a');
  a.href = 'https://www.google.com/search?q=' + encodeURIComponent(isbn); a.target = '_blank'; a.rel = 'noopener';
  a.textContent = 'Search the web for ' + isbn;
  const m = $('lookupMsg'); m.append(' ', a, '. Copy the title and author from there, and use “Image link” or “Take photo” for the cover.');
}
async function runLookup(isbnRaw) {
  const isbn = toIsbn13(isbnRaw);
  if (!/^\d{13}$/.test(isbn)) { $('lookupMsg').textContent = 'That does not look like an ISBN (10 or 13 digits).'; return; }
  $('f_isbn').value = isbn;
  if (!navigator.onLine) { $('lookupMsg').textContent = 'You are offline. Fill in the details by hand, or try again later.'; return; }
  $('lookupBtn').disabled = true; $('lookupMsg').textContent = 'Looking up the book… (searching bookshops can take a few seconds)';
  try {
    const r = await lookup(isbn);
    if (!r) {
      $('lookupMsg').textContent = lookupNote === 'nokey'
        ? 'Not found in Open Library. Google Books (which knows far more books, including Indian titles) needs a free API key: add it under Settings › Book lookup, then tap Look up again.'
        : lookupNote === 'badkey'
        ? 'Google Books refused the request. Check the API key under Settings › Book lookup (Books API enabled, website restriction includes this site).'
        : 'No match in the free book databases.';
      webSearchHint(isbn);
      return;
    }
    const set = (k, v) => { v = PLAIN_FIELDS.includes(k) ? plain(v) : v; if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) $('f_' + k).value = Array.isArray(v) ? v.join(', ') : v; };
    ['title', 'subtitle', 'authors', 'publisher', 'year', 'pages', 'language', 'description'].forEach(k => set(k, r[k]));
    editing.categories = r.categories; editing.latin = r.latin || null;
    if (!$('f_tags').value && r.categories.length) $('f_tags').value = r.categories.slice(0, 3).join(', ');
    $('lookupMsg').textContent = 'Found it. Fetching the cover…'; updateCoverPreview();
    if (!(draftCover instanceof Blob) && !(editing.cover instanceof Blob && draftCover === undefined)) {
      const c = await fetchCover(r.coverCandidates);
      if (c.blob) draftCover = c.blob; else { draftCoverUrl = c.url; }
      updateCoverPreview();
    }
    $('lookupMsg').textContent = 'Details filled in. Check them and tap Save.';
  } catch (e) {
    $('lookupMsg').textContent = 'Lookup failed (' + e.message + '). You can fill it in by hand.';
  } finally { $('lookupBtn').disabled = false; }
}

async function saveEdit(ev) {
  ev.preventDefault();
  const v = Object.fromEntries(F.map(k => [k, $('f_' + k).value.trim()]));
  if (!v.title) { $('f_title').focus(); toast('A title is needed'); return; }
  const list = s => s.split(',').map(x => x.trim()).filter(Boolean);
  const isbn = toIsbn13(v.isbn);
  const b = {
    ...editing, ...v,
    isbn, isbn10: isbn.length === 13 ? isbn13to10(isbn) : '',
    authors: list(v.authors), tags: list(v.tags),
    rating: +v.rating || 0, copies: Math.max(1, parseInt(v.copies) || 1),
    updatedAt: Date.now()
  };
  if (draftCover instanceof Blob) { b.cover = draftCover; b.coverUrl = ''; b.coverVer = Date.now(); }
  else if (draftCover === null) { b.cover = null; b.coverUrl = ''; b.coverVer = Date.now(); }
  else b.coverUrl = draftCoverUrl || b.coverUrl || '';
  delete b._s;
  if (isbn && !books.some(x => x.id === b.id)) {
    const dup = books.find(x => x.isbn === isbn);
    if (dup && !(await confirmBox(`“${dup.title}” is already in your library. Add another entry anyway?`, 'Add anyway'))) return;
  }
  await db.put(b);
  dropURL(b.id);
  indexBook(b);
  const i = books.findIndex(x => x.id === b.id);
  if (i >= 0) books[i] = b; else books.push(b);
  if (b.shelf) ls.set('lastShelf', b.shelf);
  $('editDlg').close(); render();
  toast(i >= 0 ? 'Saved' : `Added “${b.title}”`);
  scheduleSync();
}

/* ---------- Detail ---------- */
let detailId = null;
function openDetail(id) {
  const b = books.find(x => x.id === id); if (!b) return;
  detailId = id;
  const facts = [['Status', STATUS_LABEL[b.status] + (b.status === 'lent' && b.lentTo ? ` to ${b.lentTo}` : '')],
    ['Shelf', b.shelf], ['ISBN', [b.isbn, b.isbn10].filter(Boolean).join(' / ')], ['Publisher', b.publisher],
    ['Year', b.year], ['Pages', b.pages], ['Language', b.language], ['Copies', b.copies > 1 ? b.copies : ''],
    ['Added', b.addedAt ? new Date(b.addedAt).toLocaleDateString() : '']].filter(f => f[1]);
  $('detailBody').innerHTML = `
    <div class="dhead">
      <div class="cover">${coverHTML(b)}</div>
      <div>
        <h3>${esc(b.title)}</h3>
        ${b.subtitle ? `<p class="sub">${esc(b.subtitle)}</p>` : ''}
        ${b.latin?.title && INDIC_RE.test(b.title) ? `<p class="sub latin">${esc(b.latin.title)}${b.latin.authors?.length ? ' · ' + esc(b.latin.authors.join(', ')) : ''}</p>` : ''}
        <div class="tags">${(b.authors || []).map(a => `<button class="tag" data-q="${esc(a)}">${esc(a)}</button>`).join('')}</div>
        ${b.rating ? `<div class="stars" aria-label="${b.rating} stars">${'★'.repeat(b.rating)}${'☆'.repeat(5 - b.rating)}</div>` : ''}
        <div class="qs">${STATUSES.slice(1, 4).map(([k, l]) => `<button class="btn ${b.status === k ? 'solid' : ''}" data-set="${k}">${l}</button>`).join('')}</div>
      </div>
    </div>
    <dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${(b.tags || []).length ? `<div class="tags">${b.tags.map(t => `<button class="tag" data-q="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
    ${b.notes ? `<h3>My notes</h3><p class="desc">${esc(b.notes)}</p>` : ''}
    ${b.description ? `<h3>About</h3><p class="desc">${esc(b.description)}</p>` : ''}`;
  $('detailDlg').showModal();
}
async function quickStatus(k) {
  const b = books.find(x => x.id === detailId); if (!b || readOnly()) return;
  b.status = k; b.updatedAt = Date.now();
  const { _s, ...rec } = b; await db.put(rec); indexBook(b); render(); openDetail(b.id); scheduleSync();
}

/* ---------- Scanner ---------- */
// Uses the phone's built-in BarcodeDetector where it exists (Android Chrome),
// otherwise ZXing-C++ compiled to WebAssembly (iPhone / iPad / desktop), served from vendor/.
let stream = null, scanning = false, onCode = null, detector = null, hintT = null;
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the scanner')); document.head.appendChild(s); });
}
async function getDetector() {
  if (detector) return detector;
  if ('BarcodeDetector' in window) {
    try { const f = await BarcodeDetector.getSupportedFormats(); if (f.includes('ean_13')) return detector = new BarcodeDetector({ formats: FORMATS.filter(x => f.includes(x)) }); } catch {}
  }
  if (!window.BarcodeDetectionAPI) await loadScript('vendor/barcode-detector.js');
  const api = window.BarcodeDetectionAPI;
  const wasmURL = new URL('vendor/zxing_reader.wasm', location.href).href;
  api.prepareZXingModule({ overrides: { locateFile: (p, pre) => p.endsWith('.wasm') ? wasmURL : pre + p }, fireImmediately: true });
  return detector = new api.BarcodeDetector({ formats: FORMATS });
}
const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });
// Crop the middle band of the frame (where the guide box is) and enlarge it: small barcodes read far better.
// mode 0: wide centre band, 1: tight centre (small barcodes), 2: whole frame.
function cropFrame(video, mode) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  let sw = vw, sh = vh;
  if (mode === 0) { sw = vw * 0.8; sh = Math.min(vh, sw * 0.6); }
  if (mode === 1) { sw = vw * 0.5; sh = Math.min(vh, sw * 0.7); }
  const sx = (vw - sw) / 2, sy = (vh - sh) / 2;
  const scale = Math.min(2, 1400 / sw);
  work.width = Math.round(sw * scale); work.height = Math.round(sh * scale);
  wctx.drawImage(video, sx, sy, sw, sh, 0, 0, work.width, work.height);
  return work;
}
async function openScanner(cb) {
  onCode = cb;
  const msg = $('scanMsg'), video = $('video');
  msg.textContent = 'Starting camera…';
  $('scanDlg').hidden = false; document.body.classList.add('noscroll');
  if (!navigator.mediaDevices?.getUserMedia) { msg.textContent = 'Camera needs the https:// link of the app. Use “From photo” or “Type ISBN”.'; return; }
  scanning = true;
  try {
    const [det, s] = await Promise.all([getDetector(), navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })]);
    if (!scanning) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; video.srcObject = s;
    await video.play().catch(() => {});
    const track = s.getVideoTracks()[0];
    try { const c = track.getCapabilities?.(); if (c?.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}
    msg.textContent = 'Hold the barcode inside the box, about a hand’s length away';
    clearTimeout(hintT);
    hintT = setTimeout(() => { if (scanning) msg.textContent = 'Not reading yet? Move a little closer or tilt to avoid glare. You can also use “From photo”.'; }, 9000);
    let n = 0;
    const tick = async () => {
      if (!scanning) return;
      try {
        const frame = cropFrame(video, [0, 1, 0, 2][n++ % 4]);
        if (frame) {
          const r = await det.detect(frame);
          const hit = r.find(x => /^\d{8,13}$/.test(x.rawValue));
          if (hit && gotCode(hit.rawValue)) return;
        }
      } catch {}
      setTimeout(tick, 80);
    };
    tick();
  } catch (e) {
    scanning = false;
    msg.textContent = e.name === 'NotAllowedError'
      ? 'Camera access is blocked. On iPhone: Settings › Safari › Camera › Allow, then try again. Or use “From photo”.'
      : 'Could not start the camera (' + (e.message || e.name) + '). Use “From photo” or “Type ISBN”.';
  }
}
function stopScanner() {
  scanning = false; clearTimeout(hintT);
  stream?.getTracks().forEach(t => t.stop()); stream = null;
  $('video').srcObject = null;
  $('scanDlg').hidden = true; document.body.classList.remove('noscroll');
}
function gotCode(code) {
  code = String(code).replace(/\D/g, '');
  if (code.length === 12) code = '0' + code; // UPC-A as EAN-13
  if (code.length === 13 && !validEan13(code)) return false;
  const ret = document.querySelector('.reticle'); ret.classList.add('hit');
  navigator.vibrate?.(60);
  setTimeout(() => ret.classList.remove('hit'), 400);
  setTimeout(() => {
    stopScanner();
    if (!/^97[89]/.test(code)) toast('That barcode is not an ISBN, but I will try it.');
    onCode?.(code);
  }, 250);
  scanning = false;
  return true;
}
// Photos show the whole book, and busy artwork next to a small barcode confuses the reader,
// so we also scan overlapping tiles of the photo until one of them contains a readable barcode.
async function scanFromPhoto(file) {
  if (!file) return;
  const msg = $('scanMsg'); msg.textContent = 'Reading the photo…';
  try {
    const det = await getDetector();
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
    const src = document.createElement('canvas'); src.width = W; src.height = H;
    src.getContext('2d').drawImage(bmp, 0, 0, W, H);
    const tile = document.createElement('canvas'), tctx = tile.getContext('2d', { willReadFrequently: true });
    const read = async img => { const r = await det.detect(img); const hit = r.find(x => /^\d{8,13}$/.test(x.rawValue)); return hit && gotCode(hit.rawValue); };
    if (await read(src)) return;
    const pos = (L, t) => { const n = Math.max(1, Math.ceil((L - t) / (t / 3)) + 1); return [...Array(n)].map((_, i) => n === 1 ? 0 : (L - t) * i / (n - 1)); };
    for (const f of [0.4, 0.3, 0.22]) {
      const tw = Math.min(W, Math.max(W, H) * f * 1.05), th = Math.min(H, Math.max(W, H) * f);
      for (const y of pos(H, th)) for (const x of pos(W, tw)) {
        tile.width = Math.round(tw); tile.height = Math.round(th);
        tctx.drawImage(src, x, y, tw, th, 0, 0, tile.width, tile.height);
        if (await read(tile)) return;
      }
    }
    msg.textContent = 'No barcode found in that photo. Try a closer, sharper shot of the barcode.';
  } catch (e) { msg.textContent = 'Could not read that photo (' + (e.message || e.name) + ').'; }
}
function handleScanned(code) {
  const isbn = toIsbn13(code);
  const dup = books.find(b => b.isbn === isbn);
  if (dup) { toast(`Already in your library: “${dup.title}”`, 3500); openDetail(dup.id); return; }
  openEdit(null, { isbn });
  runLookup(isbn);
}

/* ---------- Account + cloud library ----------
   One library in Firestore, owned by the first Google account that signs in; the owner invites others
   by email. firestore.rules enforces who may read or write. This device keeps a full copy in IndexedDB,
   so browsing works offline and only changes travel.
   Local-only fields on a book: synced (the updatedAt the cloud has), coverSynced (cover version both sides have). */
const CFG = window.BOOKSHELF_CONFIG || {};
const APP_URL = 'https://prasunpk.github.io/bookshelf/';
const cloudOn = () => !!(CFG.firebase?.apiKey && CFG.signInClientId);
const acct = () => ls.get('account', null);               // { uid, email, name, role: owner | edit | view, owner }
const readOnly = () => acct()?.role === 'view';
const needsLogin = () => cloudOn() && !acct() && !books.length;
const cloud = { ready: null, auth: null, fs: null, lib: null, denied: '' };
const sync = { busy: false, again: false, timer: null, retry: null, delay: 0 };
const tombs = () => ls.get('tombstones', {});
function addTomb(ids) { const t = tombs(), now = Date.now(); ids.forEach(id => t[id] = now); ls.set('tombstones', t); }
const verOf = b => b.updatedAt || b.addedAt || 0;
const coverVer = b => b.coverVer || (b.cover instanceof Blob ? 1 : 0);
const isDirty = b => b.synced !== verOf(b);
const pendingCount = () => books.filter(isDirty).length + Object.keys(tombs()).length;
const strip = ({ _s, ...rec }) => rec;
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
async function pool(items, n, fn) { const it = items.values(); await Promise.all(Array.from({ length: n }, async () => { for (const x of it) await fn(x); })); }

function initCloud() {
  return cloud.ready ??= (async () => {
    await loadScript('vendor/firebase.js?v=30');
    const app = FB.initializeApp(CFG.firebase);
    cloud.auth = FB.initializeAuth(app, { persistence: [FB.indexedDBLocalPersistence, FB.browserLocalPersistence] });
    cloud.fs = FB.getFirestore(app);
    if (CFG.emulator) { FB.connectAuthEmulator(cloud.auth, 'http://127.0.0.1:9099', { disableWarnings: true }); FB.connectFirestoreEmulator(cloud.fs, '127.0.0.1', 8080); }
    await cloud.auth.authStateReady();
  })().catch(e => { cloud.ready = null; throw e; });
}
const libRef = () => FB.doc(cloud.fs, 'library', 'main');
const bookRef = id => FB.doc(cloud.fs, 'library', 'main', 'books', id);
const coverRef = id => FB.doc(cloud.fs, 'library', 'main', 'covers', id);

/* Sign-in is a full-page trip to Google and back to this same address. Pop-ups and Firebase's own redirect
   helper lose the answer on iPhone (blocked third-party storage, home-screen apps). Firebase then keeps the
   session on this device and renews it by itself. */
const randomId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
function signIn() {
  if (!navigator.onLine) { toast('You are offline. Connect to sign in.'); return; }
  const s = { state: randomId(), nonce: randomId() };
  ls.set('signin', s);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: CFG.signInClientId, redirect_uri: location.origin + location.pathname.replace(/index\.html$/, ''),
    response_type: 'id_token', scope: 'openid email profile', prompt: 'select_account', ...s }));
}
// Read Google's answer out of the address and remove it from there straight away.
const googleAnswer = (() => {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('state') || !(p.has('id_token') || p.has('error'))) return null;
  history.replaceState(null, '', location.pathname);
  const want = ls.get('signin', null); localStorage.removeItem('signin');
  if (p.has('error')) return { error: p.get('error') === 'access_denied' ? 'Sign-in was cancelled' : 'Google sign-in failed: ' + p.get('error') };
  try {
    const claims = JSON.parse(atob(p.get('id_token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (want && p.get('state') === want.state && claims.nonce === want.nonce) return { token: p.get('id_token') };
  } catch {}
  return { error: 'That sign-in did not start in this window. Please tap Sign in again.' };
})();
async function finishSignIn() {
  if (googleAnswer.error) { toast(googleAnswer.error, 5000); return; }
  syncStatus('Signing in…');
  try {
    await initCloud();
    await FB.signInWithCredential(cloud.auth, FB.GoogleAuthProvider.credential(googleAnswer.token));
    await enterLibrary();
  } catch (e) { syncStatus(''); toast('Could not sign in: ' + cloudError(e), 7000); }
}
// Returns the role this account has, or '' when it was not invited. Makes the library on the very first sign-in.
async function readLibrary(mayCreate) {
  const u = cloud.auth.currentUser; let snap;
  try { snap = await FB.getDoc(libRef()); }
  catch (e) { if (e.code === 'permission-denied') return ''; throw e; }
  if (!snap.exists()) {
    if (!mayCreate) return '';
    if (!(await confirmBox(`No library exists yet. Create it with ${u.email} as the owner? The owner decides who else can see it.`, 'Create my library'))) return '';
    await FB.setDoc(libRef(), { owner: u.uid, ownerName: u.displayName || '', members: {}, createdAt: FB.serverTimestamp() });
    snap = await FB.getDoc(libRef());
  }
  cloud.lib = snap.data();
  return cloud.lib.owner === u.uid ? 'owner' : cloud.lib.members[u.email.toLowerCase()] || '';
}
function setAccount(role) {
  const u = cloud.auth.currentUser;
  ls.set('account', { uid: u.uid, email: u.email, name: u.displayName || '', role, owner: cloud.lib.ownerName || 'Shared' });
  if (!ls.get('name', '') && u.displayName) { ls.set('name', u.displayName.split(' ')[0]); applyName(); }
}
async function clearLocal() {
  await db.clear(); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); books = [];
  ls.set('tombstones', {}); ls.set('cursor', null); ls.set('sharedLib', null);
}
async function enterLibrary() {
  const role = await readLibrary(true), email = cloud.auth.currentUser.email;
  if (!role) { cloud.denied = email; await FB.signOut(cloud.auth); syncStatus(''); render(); toast(`${email} has not been invited to this library`, 6000); return; }
  cloud.denied = '';
  if (!acct()) { // first sign-in here: decide what happens to books already on this device
    const n = books.length, some = `${n} book${n === 1 ? '' : 's'}`;
    ls.set('cursor', null);
    if (ls.get('sharedLib', null)) await clearLocal(); // an old copy of someone else's shelf
    else if (n && role !== 'owner') {
      const add = role === 'edit' && await confirmBox(`Add the ${some} on this device to ${cloud.lib.ownerName || 'the shared'}’s library?`, 'Add them');
      if (!add) {
        if (!(await confirmBox(`The ${some} on this device will be replaced by the shared library. Save a backup first if you want to keep them. Continue?`, 'Replace'))) { await FB.signOut(cloud.auth); syncStatus(''); return; }
        await clearLocal();
      }
    }
    for (const k of ['driveOn', 'driveToken', 'syncPending', 'gclient']) localStorage.removeItem(k); // left over from Google Drive sync
  }
  else if (role === 'view' && pendingCount()) await clearLocal(); // no longer an editor: take the library as it is
  setAccount(role); applyMode(); render();
  await runSync(true);
}
async function signOutHere() {
  if (navigator.onLine && pendingCount()) await runSync(false);
  const n = pendingCount();
  if (!(await confirmBox(n && !readOnly() ? `${n} change${n === 1 ? ' has' : 's have'} not reached your library yet and will be lost. Sign out anyway?`
    : 'Sign out? The books are removed from this device and stay safe in your library.', 'Sign out'))) return;
  while (sync.busy) await new Promise(r => setTimeout(r, 100));
  clearTimeout(sync.timer); clearTimeout(sync.retry);
  try { await initCloud(); await FB.signOut(cloud.auth); } catch (e) { toast('Could not sign out: ' + cloudError(e), 5000); return; }
  localStorage.removeItem('account'); localStorage.removeItem('name'); applyName(); cloud.lib = null; await clearLocal();
  $('setDlg').close(); applyMode(); render(); syncStatus(''); toast('Signed out');
}

const cloudError = e => ({
  'permission-denied': 'the library refused access. The database rules may not be published yet.',
  'resource-exhausted': 'today’s free limit is used up. Changes are saved here and will sync tomorrow.',
  'auth/network-request-failed': 'no connection to Google.',
  'auth/invalid-credential': 'Google’s answer was not accepted. Check the Client ID belongs to the Firebase project.'
}[e.code] || e.message || String(e));

function syncStatus(text) {
  if (text != null) ls.set('syncStatus', text);
  const a = acct(), n = a ? pendingCount() : 0, lost = !!a && !!cloud.auth && !cloud.auth.currentUser;
  $('syncState').textContent = a ? (lost ? 'Signed out. Sign in again to keep syncing.' : ls.get('syncStatus', '') || 'Signed in')
    : ls.get('syncStatus', '') || (cloudOn() ? 'Not signed in.' : 'Your books are only on this device.');
  $('acctName').textContent = a ? `${a.name ? a.name + ' · ' : ''}${a.email}` : '';
  $('signInBtn').hidden = !cloudOn() || (!!a && !lost); $('syncNow').hidden = !a || lost; $('signOutBtn').hidden = !a;
  $('avatar').classList.toggle('synced', !!a && !n && !lost);
  $('avatar').classList.toggle('pending', !!a && (n > 0 || lost));
  $('syncBanner').hidden = !(navigator.onLine && cloudOn() && (lost || (!a && books.length)));
  $('syncBannerText').textContent = lost ? 'Sign in again to keep syncing' : 'Sign in to keep these books in your account';
}

/* ---------- Sync ---------- */
async function pull() {
  const T = tombs(), cur = ls.get('cursor', null), first = !cur, met = new Set();
  // Look one minute back so a write that landed out of order is not missed; `recent` skips what we already have.
  const recent = cur?.recent || {}, from = FB.Timestamp.fromMillis(Math.max(0, (cur?.ms || 0) - 60000));
  let ms = cur?.ms || 0, last = null, changed = 0;
  for (;;) {
    const parts = [FB.where('rev', '>', from), FB.orderBy('rev'), ...(last ? [FB.startAfter(last)] : []), FB.limit(400)];
    const snap = await FB.getDocs(FB.query(FB.collection(cloud.fs, 'library', 'main', 'books'), ...parts));
    const byId = new Map(books.map(b => [b.id, b])), toPut = [], toDel = [];
    for (const d of snap.docs) {
      const { rev, ...r } = d.data(), key = rev.valueOf(); met.add(r.id); ms = Math.max(ms, rev.toMillis());
      if (recent[r.id]?.key === key) continue;
      recent[r.id] = { key, ms: rev.toMillis() };
      if (T[r.id]) { if (r.deleted || T[r.id] < verOf(r)) delete T[r.id]; else continue; }
      const l = byId.get(r.id), dirty = l && isDirty(l);
      if (r.deleted) { if (l && !(dirty && verOf(l) > verOf(r))) toDel.push(r.id); continue; }
      if (dirty && verOf(l) > verOf(r)) continue;                      // our newer edit goes up in push()
      const same = l && verOf(l) === verOf(r) && coverVer(l) === coverVer(r);
      if (same && !dirty) continue;
      const ownNewCover = dirty && !same && coverVer(l) !== l.coverSynced;
      toPut.push(same ? { ...strip(l), coverVer: coverVer(r), synced: verOf(r), coverSynced: coverVer(r) }
        : { ...r, cover: r.coverVer && l ? l.cover ?? null : null, synced: verOf(r), coverSynced: r.coverVer ? (ownNewCover ? null : l?.coverSynced ?? null) : 0 });
      if (!same) changed++;
    }
    if (toPut.length) await db.putMany(toPut);
    for (const id of toDel) { await db.del(id); dropURL(id); changed++; }
    if (toPut.length || toDel.length) {
      const put = new Map(toPut.map(b => [b.id, b])), del = new Set(toDel);
      toPut.forEach(b => dropURL(b.id));
      books = books.filter(b => !put.has(b.id) && !del.has(b.id)).concat(toPut.map(indexBook)); render();
    }
    last = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < 400) break;
  }
  if (first) for (const id in T) if (!met.has(id)) delete T[id];       // deleted here before the cloud ever had it
  ls.set('tombstones', T);
  for (const id in recent) if (recent[id].ms < ms - 60000) delete recent[id];
  ls.set('cursor', { ms, recent });
  return changed;
}
async function pullCovers() {
  const want = books.filter(b => !isDirty(b) && b.coverVer && b.coverSynced !== b.coverVer);
  let done = 0;
  await pool(want, 6, async w => {
    const s = await FB.getDoc(coverRef(w.id)), b = books.find(x => x.id === w.id);
    if (!b || isDirty(b) || b.coverVer !== w.coverVer) return;         // changed meanwhile
    b.cover = s.exists() ? new Blob([s.data().data.toUint8Array()], { type: 'image/jpeg' }) : null;
    b.coverSynced = b.coverVer; dropURL(b.id); await db.put(strip(b));
    if (++done % 24 === 0) { render(); syncStatus(`Fetching covers… ${done} of ${want.length}`); }
  });
  if (done) render();
}
// Covers live in the database, so keep them small: about 100 KB each.
async function cloudCover(blob) {
  const bmp = await createImageBitmap(blob); let out = null;
  for (const [max, q] of [[700, .78], [600, .7], [480, .6], [360, .5]]) {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    out = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    if (out && out.size <= 140000) break;
  }
  return out;
}
async function push() {
  const T = tombs(), ids = Object.keys(T), dirty = books.filter(isDirty), total = dirty.length;
  for (const part of chunks(ids, 200)) {
    const w = FB.writeBatch(cloud.fs);
    for (const id of part) { w.set(bookRef(id), { id, deleted: true, updatedAt: T[id], rev: FB.serverTimestamp() }); w.delete(coverRef(id)); }
    await w.commit();
    const now = tombs(); part.forEach(id => { if (now[id] === T[id]) delete now[id]; }); ls.set('tombstones', now);
  }
  let sent = 0;
  for (const part of chunks(dirty, 50)) {
    const w = FB.writeBatch(cloud.fs), marks = [];
    await pool(part, 4, async b => { // the picture goes first, so other devices never see a book whose cover is missing
      const ver = coverVer(b), v = verOf(b);
      const { cover, synced, coverSynced, ...meta } = strip(b);
      if (ver !== (coverSynced ?? 0)) {
        if (cover instanceof Blob) {
          const small = await cloudCover(cover).catch(() => null);
          if (small) await FB.setDoc(coverRef(b.id), { data: FB.Bytes.fromUint8Array(new Uint8Array(await small.arrayBuffer())), ver });
          else meta.coverVer = 0;                                      // unreadable image: keep it here, send the book without it
        } else await FB.deleteDoc(coverRef(b.id));
      }
      const rec = JSON.parse(JSON.stringify({ ...meta, coverVer: meta.coverVer === 0 ? 0 : ver, updatedAt: v }, (k, x) => typeof x === 'string' ? x.slice(0, 50000) : x));
      w.set(bookRef(b.id), { ...rec, rev: FB.serverTimestamp() });
      marks.push([b.id, v, ver]);
    });
    await w.commit();
    const save = [];
    for (const [id, v, ver] of marks) {
      const b = books.find(x => x.id === id); if (!b) continue;
      b.synced = v; if (!b.updatedAt) b.updatedAt = v;
      if (coverVer(b) === ver) b.coverVer = ver;
      b.coverSynced = ver; save.push(strip(b));
    }
    await db.putMany(save); sent += part.length;
    if (total > 50) syncStatus(`Saving to your library… ${sent} of ${total}`);
  }
  return total + ids.length;
}
async function runSync(interactive = false) {
  if (!cloudOn() || !acct()) return;
  if (sync.busy) { sync.again = true; return; }
  sync.busy = true; $('syncNow').disabled = true; clearTimeout(sync.retry);
  try {
    if (!navigator.onLine) { syncStatus(OFFLINE); return; }
    await initCloud();
    if (!cloud.auth.currentUser) { syncStatus(''); return; }
    if (interactive) syncStatus('Syncing…');
    const before = acct().role, role = await readLibrary(false);
    if (!role) {
      if (before === 'owner') throw Object.assign(new Error(), { code: 'permission-denied' });
      cloud.denied = acct().email; localStorage.removeItem('account'); await FB.signOut(cloud.auth); await clearLocal();
      applyMode(); render(); syncStatus(''); toast('The owner has removed your access to this library', 6000); return;
    }
    setAccount(role);
    if (role !== before) { if (role === 'view') await clearLocal(); applyMode(); render(); }
    const down = await pull();
    const up = role === 'view' ? 0 : await push();
    await pullCovers();
    sync.delay = 0; updateStorageInfo(); listMembers();
    syncStatus(`Synced at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${books.length} book${books.length === 1 ? '' : 's'}`);
    if (interactive) toast(up > 1 ? `${up} changes saved to your library` : 'Up to date'); else if (down) toast(`${down} update${down === 1 ? '' : 's'} from your library`);
  } catch (e) {
    const offline = !navigator.onLine || e.code === 'unavailable' || e instanceof TypeError;
    syncStatus(offline ? OFFLINE : 'Not synced: ' + cloudError(e));
    sync.delay = Math.min(600000, (sync.delay || 15000) * 2); sync.retry = setTimeout(() => runSync(false), sync.delay);
    if (interactive) toast(offline ? OFFLINE : 'Not synced: ' + cloudError(e), 5000);
  } finally {
    sync.busy = false; $('syncNow').disabled = false;
    if (sync.again) { sync.again = false; runSync(false); }
  }
}
const OFFLINE = 'Offline. Changes are saved here and will sync when you are back online.';
// Every local change goes up within a second, or as soon as the connection returns.
function scheduleSync() {
  if (!acct() || readOnly()) return;
  syncStatus(); clearTimeout(sync.timer); sync.timer = setTimeout(() => runSync(false), 800);
}

/* ---------- Sharing ---------- */
function listMembers() {
  const box = $('memberList'); if (acct()?.role !== 'owner') { box.innerHTML = ''; return; }
  if (!cloud.lib) { box.innerHTML = '<p class="note small">Connect to the internet to see who has access.</p>'; return; }
  const people = Object.entries(cloud.lib.members).sort();
  box.innerHTML = people.length ? people.map(([m, r]) => `<div class="member" data-member="${esc(m)}"><span><b>${esc(m)}</b></span>
    <select data-role aria-label="Access for ${esc(m)}"><option value="view"${r === 'view' ? ' selected' : ''}>Can view</option><option value="edit"${r === 'edit' ? ' selected' : ''}>Can edit</option></select>
    <button class="btn ghost" data-send>Send link</button><button class="btn ghost" data-unshare>Remove</button></div>`).join('')
    : '<p class="note small">Nobody else has access yet.</p>';
}
async function setMember(email, role) { // role null removes the person
  await initCloud();
  await FB.updateDoc(libRef(), new FB.FieldPath('members', email), role || FB.deleteField());
  if (role) cloud.lib.members[email] = role; else delete cloud.lib.members[email];
  listMembers();
}
async function invite() {
  const email = $('shareEmail').value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Enter their Google account email'); return; }
  if (email === acct().email.toLowerCase()) { toast('That is your own account'); return; }
  if (!cloud.lib) { toast('Connect to the internet to invite people'); return; }
  $('shareBtn').disabled = true;
  try { await setMember(email, $('shareRole').value); $('shareEmail').value = ''; toast(`${email} now has access. Tap “Send link” to tell them.`, 5000); }
  catch (e) { toast('Not shared: ' + cloudError(e), 5000); } finally { $('shareBtn').disabled = false; }
}
async function sendLink(email) {
  const text = `I'm sharing my Bookshelf library with you. Open the link and sign in with Google as ${email}.`;
  if (navigator.share) { try { await navigator.share({ title: 'Bookshelf', text, url: APP_URL }); } catch {} return; }
  location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('My Bookshelf library')}&body=${encodeURIComponent(text + '\n\n' + APP_URL)}`;
}
// Owner / editor / viewer: what this login may do
function applyMode() {
  const a = acct();
  document.body.classList.toggle('readonly', readOnly());
  document.body.classList.toggle('guest', !!a && a.role !== 'owner');
  $('shareOwn').hidden = $('shareHead').hidden = a?.role !== 'owner';
  $('roleText').textContent = !a ? 'Sign in once on each phone or computer. Your books then appear on all of them, and you stay signed in until you sign out.'
    : a.role === 'owner' ? 'This is your library. It is the same on every device where you sign in.'
    : `You’re using ${a.owner}’s library. ${a.role === 'edit' ? 'You can add and edit books.' : 'You can browse and search; only the owner and editors can change it.'}`;
}

/* ---------- Backup ---------- */
const blobToDataURL = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = () => r(''); f.readAsDataURL(b); });
async function dataURLToBlob(u) { try { return await (await fetch(u)).blob(); } catch { return null; } }
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function exportJson() {
  toast('Preparing backup…');
  const out = [];
  for (const b of books) {
    const { _s, cover, synced, coverSynced, ...rec } = b;
    if (cover instanceof Blob) rec.coverData = await blobToDataURL(cover);
    out.push(rec);
  }
  const blob = new Blob([JSON.stringify({ app: 'bookshelf', version: 1, exportedAt: new Date().toISOString(), books: out })], { type: 'application/json' });
  await saveFile(blob, `bookshelf-backup-${stamp()}.json`);
  ls.set('lastBackup', Date.now()); updateStorageInfo();
}
async function exportCsv() {
  const cols = ['title', 'subtitle', 'authors', 'isbn', 'publisher', 'year', 'pages', 'language', 'status', 'lentTo', 'shelf', 'copies', 'rating', 'tags', 'notes'];
  const cell = v => { v = Array.isArray(v) ? v.join('; ') : String(v ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const csv = '\ufeff' + [cols.join(','), ...books.map(b => cols.map(c => cell(b[c])).join(','))].join('\n');
  await saveFile(new Blob([csv], { type: 'text/csv' }), `bookshelf-${stamp()}.csv`);
}
async function importJson(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    const list = Array.isArray(j) ? j : j.books;
    if (!Array.isArray(list)) throw new Error('Not a Bookshelf backup');
    let added = 0, updated = 0; const recs = [];
    for (const r of list) {
      if (!r || !r.id || !r.title) continue;
      const cur = books.find(b => b.id === r.id);
      if (cur && (cur.updatedAt || 0) > (r.updatedAt || 0)) continue;
      const { coverData, synced, coverSynced, ...rec } = r;
      if (cur?.coverSynced != null) rec.coverSynced = cur.coverSynced;
      if (coverData) rec.cover = await dataURLToBlob(coverData);
      recs.push(rec); cur ? updated++ : added++;
    }
    recs.forEach(r => { if (r.cover instanceof Blob && !r.coverVer) r.coverVer = r.updatedAt || Date.now(); });
    await db.putMany(recs);
    scheduleSync();
    urls.forEach(u => URL.revokeObjectURL(u)); urls.clear();
    books = (await db.all()).map(indexBook); render(); updateStorageInfo();
    toast(`Restored: ${added} added, ${updated} updated`, 3500);
  } catch (e) { toast('Could not restore: ' + e.message, 4000); }
}
async function updateStorageInfo() {
  let s = `${books.length} book${books.length === 1 ? "" : "s"} stored on this device.`;
  try { const e = await navigator.storage?.estimate?.(); if (e?.usage) s += ` Using ${(e.usage / 1048576).toFixed(1)} MB.`; } catch {}
  try { if (await navigator.storage?.persisted?.()) s += ' Storage is protected from automatic clean-up.'; } catch {}
  const lb = ls.get('lastBackup', 0);
  s += lb ? ` Last backup: ${new Date(lb).toLocaleDateString()}.` : ' No backup saved yet.';
  $('storageInfo').textContent = s;
}

/* ---------- Events ---------- */
let qT;
$('q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { ui.q = e.target.value; shown = PAGE; render(); }, 60); });
for (const id of ['chips', 'sidenav']) $(id).addEventListener('click', e => { const c = e.target.closest('[data-status]'); if (!c) return; ui.status = c.dataset.status; shown = PAGE; render(); });
$('sort').value = ui.sort;
$('sort').addEventListener('change', e => { ui.sort = e.target.value; ls.set('sort', ui.sort); render(); });
$('shelfFilter').addEventListener('change', e => { ui.shelf = e.target.value; shown = PAGE; render(); });
$('viewToggle').addEventListener('click', () => { ui.view = ui.view === 'grid' ? 'list' : 'grid'; ls.set('view', ui.view); render(); });
$('list').addEventListener('click', e => {
  if (e.target.id === 'moreBtn') { shown += PAGE; render(); return; }
  const b = e.target.closest('.book'); if (b) openDetail(b.dataset.id);
});

$('navScan').addEventListener('click', () => openScanner(handleScanned));
$('navAdd').addEventListener('click', () => openEdit());
const openSettings = () => { listMembers(); $('gkey').value = ls.get('gkey', ''); syncStatus(); $('userName').value = ls.get('name', ''); updateStorageInfo(); $('setDlg').showModal(); };
for (const id of ['navSettings', 'sideSettings', 'avatar']) $(id).addEventListener('click', openSettings);
$('sideAbout').addEventListener('click', () => $('aboutDlg').showModal());
$('aboutClose').addEventListener('click', () => $('aboutDlg').close());
$('emptyScan').addEventListener('click', () => openScanner(handleScanned));
$('emptyAdd').addEventListener('click', () => openEdit());
$('userName').addEventListener('input', e => { ls.set('name', e.target.value); applyName(); });
$('themeToggle').addEventListener('click', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; ls.set('theme', t); applyTheme(t); });

$('scanClose').addEventListener('click', stopScanner);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('scanDlg').hidden) stopScanner(); });
$('scanFile').addEventListener('change', e => { scanFromPhoto(e.target.files[0]); e.target.value = ''; });
$('scanManual').addEventListener('click', () => {
  stopScanner();
  if ($('editDlg').open) { $('f_isbn').focus(); return; }
  openEdit();
});

$('editForm').addEventListener('submit', saveEdit);
$('editCancel').addEventListener('click', () => $('editDlg').close());
$('lookupBtn').addEventListener('click', () => runLookup($('f_isbn').value));
$('f_isbn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runLookup($('f_isbn').value); } });
$('editScan').addEventListener('click', () => openScanner(code => { $('f_isbn').value = code; runLookup(code); }));
$('f_status').addEventListener('change', updateLentRow);
$('f_title').addEventListener('input', () => { if (!(draftCover instanceof Blob) && !draftCoverUrl && !(editing.cover instanceof Blob)) updateCoverPreview(); });
$('coverCam').addEventListener('change', e => { setCoverFile(e.target.files[0]); e.target.value = ''; });
$('coverPick').addEventListener('change', e => { setCoverFile(e.target.files[0]); e.target.value = ''; });
$('coverLinkBtn').addEventListener('click', () => { $('coverLinkRow').hidden = !$('coverLinkRow').hidden; if (!$('coverLinkRow').hidden) $('coverLink').focus(); });
$('coverLinkUse').addEventListener('click', async () => {
  const u = $('coverLink').value.trim();
  if (!/^https?:\/\//i.test(u)) { toast('Paste a link that starts with https://'); return; }
  $('coverLinkUse').disabled = true;
  const c = await fetchCover([u]);   // keeps a copy on the phone when the site allows it
  if (c.blob) draftCover = c.blob; else { draftCover = undefined; draftCoverUrl = u; if (editing.cover instanceof Blob) editing.cover = null; }
  $('coverLinkUse').disabled = false; $('coverLinkRow').hidden = true; $('coverLink').value = ''; updateCoverPreview();
});
$('coverRemove').addEventListener('click', () => { draftCover = null; draftCoverUrl = ''; updateCoverPreview(); });
$('deleteBtn').addEventListener('click', async () => {
  if (!(await confirmBox(`Delete “${editing.title}” from your library?`, 'Delete'))) return;
  await db.del(editing.id); dropURL(editing.id); addTomb([editing.id]); scheduleSync();
  books = books.filter(b => b.id !== editing.id);
  $('editDlg').close(); if ($('detailDlg').open) $('detailDlg').close(); render(); toast('Deleted');
});

$('detailClose').addEventListener('click', () => $('detailDlg').close());
$('detailEdit').addEventListener('click', () => { const b = books.find(x => x.id === detailId); $('detailDlg').close(); openEdit(b); });
$('detailBody').addEventListener('click', e => {
  const t = e.target.closest('[data-q]'); if (t) { $('detailDlg').close(); $('q').value = ui.q = t.dataset.q; ui.status = ''; render(); window.scrollTo(0, 0); return; }
  const s = e.target.closest('[data-set]'); if (s) quickStatus(s.dataset.set);
});

$('setClose').addEventListener('click', () => $('setDlg').close());
$('gkey').addEventListener('change', e => ls.set('gkey', e.target.value.trim()));
$('exportJson').addEventListener('click', exportJson);
$('exportCsv').addEventListener('click', exportCsv);
$('importFile').addEventListener('change', e => { importJson(e.target.files[0]); e.target.value = ''; });
$('wipeBtn').addEventListener('click', async () => {
  if (!books.length) return;
  if (!(await confirmBox(`Delete all ${books.length} books${acct() ? ' from your library, on every device' : ' from this device'}? Save a backup first if you may want them back.`, 'Delete all'))) return;
  addTomb(books.map(b => b.id)); scheduleSync();
  await db.clear(); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); books = []; render(); updateStorageInfo(); toast('All books deleted');
});
// Close sheets by tapping the dimmed backdrop.
for (const id of ['detailDlg', 'setDlg', 'aboutDlg']) $(id).addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

for (const id of ['signInBtn', 'emptySignIn']) $(id).addEventListener('click', signIn);
$('syncBannerBtn').addEventListener('click', signIn);
$('syncNow').addEventListener('click', () => runSync(true));
$('signOutBtn').addEventListener('click', signOutHere);
$('shareBtn').addEventListener('click', invite);
$('memberList').addEventListener('click', async e => {
  const m = e.target.closest('[data-member]')?.dataset.member; if (!m) return;
  if (e.target.closest('[data-send]')) sendLink(m);
  if (e.target.closest('[data-unshare]') && await confirmBox(`Remove ${m} from your library?`, 'Remove')) setMember(m, null).then(() => toast('Access removed'), x => toast('Not removed: ' + cloudError(x), 5000));
});
$('memberList').addEventListener('change', e => {
  const m = e.target.closest('[data-member]')?.dataset.member; if (!m) return;
  setMember(m, e.target.value).then(() => toast('Access changed'), x => { toast('Not changed: ' + cloudError(x), 5000); listMembers(); });
});
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runSync(false); });
addEventListener('online', () => { syncStatus(); runSync(false); });
addEventListener('offline', () => syncStatus(acct() ? OFFLINE : null));
setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) runSync(false); }, 60000); // pick up changes from other devices

// One-time: books saved earlier in English letters (Taranatha tantrika samagra) get their own script back,
// unless the title or author was edited by hand.
async function nativeScriptMigration() {
  if (!googleKey() || !navigator.onLine) return;
  const done = new Set(ls.get('scriptChecked', []));
  const todo = books.filter(b => b.isbn && !done.has(b.isbn) && SCRIPT_OF[langCode(b.language)] && !INDIC_RE.test(b.title || ''));
  if (!todo.length) return;
  const fixed = [];
  for (const b of todo) {
    try {
      done.add(b.isbn);
      const g = await fromGoogle(b.isbn); if (!g || !marked(g.title)) continue;
      const r = nativeScript({ ...g, publisher: g.publisher || '' });
      if (!INDIC_RE.test(r.title)) continue;
      if (plain(g.title) === b.title) b.title = r.title;
      if (JSON.stringify(plain(g.authors)) === JSON.stringify(b.authors || [])) b.authors = r.authors;
      if (!INDIC_RE.test(b.title)) continue;
      b.latin = r.latin; b.language = r.language; b.updatedAt = Date.now(); indexBook(b);
      const { _s, ...rec } = b; fixed.push(rec);
    } catch { done.delete(b.isbn); break; } // offline or quota: try again next time
  }
  ls.set('scriptChecked', [...done]);
  try { if (fixed.length) { await db.putMany(fixed); render(); scheduleSync(); } } catch {}
}

/* ---------- Boot ---------- */
(async () => {
  try { books = (await db.all()).map(indexBook); }
  catch (e) { toast('Storage is unavailable in this browser mode (private browsing?)', 6000); }
  applyTheme(document.documentElement.dataset.theme || 'dark'); applyName();
  if (!ls.get('plainNamesV1', false)) { // one-time cleanup of books saved before accent marks were stripped
    const fixed = [];
    for (const b of books) {
      if (PLAIN_FIELDS.some(k => JSON.stringify(plain(b[k])) !== JSON.stringify(b[k]))) {
        PLAIN_FIELDS.forEach(k => b[k] = plain(b[k])); b.updatedAt = Date.now(); indexBook(b);
        const { _s, ...rec } = b; fixed.push(rec);
      }
    }
    try { if (fixed.length) { await db.putMany(fixed); scheduleSync(); } ls.set('plainNamesV1', true); } catch {}
  }
  if (!acct()) localStorage.removeItem('syncStatus'); // e.g. an old Google Drive message
  $('lookupKey').hidden = !!CFG.googleBooksKey && !ls.get('gkey', '');
  applyMode(); render(); syncStatus(); googleAnswer ? finishSignIn() : runSync(false);
  nativeScriptMigration();
  try { await navigator.storage?.persist?.(); } catch {}
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  const params = new URLSearchParams(location.search);
  if (params.get('action') === 'scan' && !needsLogin()) openScanner(handleScanned);
  if (params.get('action') === 'add' && !needsLogin()) openEdit();
})();
}
