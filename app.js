/* Bookshelf: a private, offline-first catalog of physical books.
   Books live in the owner's Firestore library, and in memory while the app is open. Nothing is stored on the device. */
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
// A book is either lent out (status 'lent') or not. Older books may still carry read/unread/wishlist: that counts as not lent.
const isLent = b => b.status === 'lent';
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

/* ---------- State ---------- */
let books = [];
const urls = new Map();           // id -> object URL for cover blob
let shown = PAGE;
const ui = { q: '', lent: false, shelf: '', sort: ls.get('sort', 'added'), view: ls.get('view', 'grid') };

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
    (b.tags || []).join(' '), (b.categories || []).join(' '), b.shelf, b.notes, isLent(b) ? 'Lent out ' + (b.lentTo || '') : ''].join(' | '));
  return b;
}
const authorStr = b => (b.authors || []).join(', ');
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* ---------- Rendering ---------- */
function filtered() {
  const terms = norm(ui.q).split(/\s+/).filter(Boolean);
  let out = books.filter(b =>
    (!ui.lent || isLent(b)) &&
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
  const ph = cloud.phase, waiting = cloud.old?.length || 0;
  $('emptyTitle').innerHTML = ph === 'open' ? 'Your shelf is <em>empty.</em>' : ph === 'loading' ? 'Opening your <em>library…</em>' : ph === 'error' ? 'Can’t open your <em>library.</em>' : 'Your books, <em>everywhere.</em>';
  $('emptyText').innerHTML = ph === 'loading' ? '' : ph === 'error' ? `Your books are kept online, and something went wrong: ${esc(cloud.error)}`
    : ph === 'login' ? (cloud.denied ? `<b>${esc(cloud.denied)}</b> has not been invited to this library. Ask the owner to invite this exact address, or sign in with another account.`
      : `Sign in with Google to open your library. You stay signed in on this device.${waiting ? ` <b>${plural(waiting)}</b> saved on this device will move into it.` : ''}`)
    : readOnly() ? 'The owner has not added any books yet.' : 'Tap <b>Scan</b> to add a book by its barcode, or <b>Add</b> to type it in.';
  $('emptyDrive').hidden = !(ph === 'open' && acct()?.role === 'owner'); $('emptySignIn').hidden = ph !== 'login'; $('emptyRetry').hidden = ph !== 'error';
  $('acctCount').textContent = ph === 'open' ? plural(books.length) : '';
  document.body.classList.toggle('is-empty', !books.length);
  const slice = items.slice(0, shown);
  list.innerHTML = slice.map(b => `
    <button class="book" data-id="${esc(b.id)}">
      <div class="cover" data-cover="${esc(b.id)}">${coverHTML(b)}${isLent(b) ? '<span class="badge">Lent out</span>' : ''}</div>
      <div>
        <div class="t">${esc(b.title || 'Untitled')}</div>
        <div class="a">${esc(authorStr(b))}</div>
        <div class="meta">${esc([b.year, b.shelf, isLent(b) ? 'Lent out' : ''].filter(Boolean).join(' · '))}</div>
      </div>
    </button>`).join('') +
    (items.length > shown ? `<button class="btn more" id="moreBtn">Show ${Math.min(PAGE, items.length - shown)} more of ${items.length - shown}</button>` : '') +
    (books.length && !items.length ? `<p class="empty" style="grid-column:1/-1">${ui.q ? `No books match “${esc(ui.q)}”.` : ui.lent ? 'No books are lent out.' : 'No books here.'}</p>` : '');
  renderChips(); watchCovers(list);
}

const ico = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
function renderChips() {
  const filters = [['', 'All', 'All Books', 'grid', books.length, !ui.lent], ['lent', 'Lent out', 'Lent out', 'lent', books.filter(isLent).length, ui.lent]];
  $('chips').innerHTML = filters.map(([k, l, , i, n, on]) =>
    `<button class="chip" data-filter="${k}" aria-pressed="${on}">${k ? `${ico(i)}${l} <span class="n">${n}</span>` : l}</button>`).join('');
  $('sidenav').innerHTML = filters.map(([k, , l, i, n, on]) =>
    `<button class="snav" data-filter="${k}" aria-pressed="${on}">${ico(i)}<span>${l}</span><b class="cnt">${n}</b></button>`).join('');
  const shelves = [...new Set(books.map(b => b.shelf).filter(Boolean))].sort();
  const sf = $('shelfFilter');
  sf.innerHTML = `<option value="">All shelves</option>` + shelves.map(s => `<option ${s === ui.shelf ? 'selected' : ''}>${esc(s)}</option>`).join('');
  $('shelfList').innerHTML = shelves.map(s => `<option value="${esc(s)}">`).join('');
  $('viewToggle').innerHTML = ico(ui.view === 'grid' ? 'list' : 'grid');
}

/* ---------- Theme ---------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('themeToggle').innerHTML = ico(t === 'dark' ? 'sun' : 'moon');
  $('themeColor').content = t === 'dark' ? '#12111c' : '#f6f4fb';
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
let lastShelf = '';
let editing = null;      // book being edited (copy)
let draftCover = undefined; // Blob | null (removed) | undefined (unchanged)
let draftCoverUrl = '';
const F = ['isbn', 'title', 'subtitle', 'authors', 'publisher', 'year', 'pages', 'language', 'rating', 'lentTo', 'shelf', 'copies', 'tags', 'description', 'notes'];

function openEdit(b = null, preset = {}) {
  if (readOnly()) { toast('This shared library is view only'); return; }
  if (needsLogin()) { toast('Sign in first'); return; }
  editing = b ? { ...b } : { id: crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2), status: '', copies: 1, addedAt: Date.now() };
  draftCover = undefined; draftCoverUrl = editing.coverUrl || '';
  const v = { ...editing, ...preset };
  for (const k of F) {
    const el = $('f_' + k); let val = v[k];
    if (Array.isArray(val)) val = val.join(', ');
    el.value = val ?? (k === 'rating' ? '0' : '');
  }
  $('f_lent').checked = isLent(editing); if (!isLent(editing)) $('f_lentTo').value = '';
  if (preset.shelf == null && !b) $('f_shelf').value = lastShelf;
  $('editTitle').textContent = b ? 'Edit book' : 'Add book';
  $('deleteBtn').hidden = !b; $('lookupMsg').textContent = '';
  updateLentRow(); updateCoverPreview();
  if (b) loadCover(b).then(() => { if (editing?.id === b.id && draftCover === undefined && !(editing.cover instanceof Blob)) { editing.cover = books.find(x => x.id === b.id)?.cover || null; updateCoverPreview(); } }).catch(() => {});
  $('editDlg').showModal(); showEditTab('book');
  if (!b && !preset.isbn) setTimeout(() => $('f_isbn').focus(), 50);
}
// The form is split into tabs that each fit the screen, so it does not scroll.
function showEditTab(k) {
  for (const t of $('editTabs').children) { const on = t.dataset.tab === k; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $('epanel-' + t.dataset.tab).hidden = !on; }
}
function updateLentRow() { $('lentRow').hidden = !$('f_lent').checked; }
function updateCoverPreview() {
  let src = '';
  if (draftCover instanceof Blob) src = URL.createObjectURL(draftCover);
  else if (draftCover === undefined && editing.cover instanceof Blob) src = coverURL(editing);
  else if (draftCoverUrl) src = draftCoverUrl;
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
  const m = $('lookupMsg'); m.append(' ', a, '. Copy the title and author from there, and add a picture under Cover.');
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
  if (!v.title) { showEditTab('book'); $('f_title').focus(); toast('A title is needed'); return; }
  const list = s => s.split(',').map(x => x.trim()).filter(Boolean);
  const isbn = toIsbn13(v.isbn);
  let b = {
    ...editing, ...v,
    status: $('f_lent').checked ? 'lent' : '', lentTo: $('f_lent').checked ? v.lentTo : '',
    isbn, isbn10: isbn.length === 13 ? isbn13to10(isbn) : '',
    authors: list(v.authors), tags: list(v.tags),
    rating: +v.rating || 0, copies: Math.max(1, parseInt(v.copies) || 1),
    updatedAt: Date.now()
  };
  if (draftCover instanceof Blob) { b.cover = draftCover; b.coverUrl = ''; b.coverVer = Date.now(); }
  else if (draftCover === null) { b.cover = null; b.coverUrl = draftCoverUrl; b.coverVer = 0; }
  else b.coverUrl = draftCoverUrl || b.coverUrl || '';
  delete b._s;
  if (isbn && !books.some(x => x.id === b.id)) {
    const dup = books.find(x => x.isbn === isbn);
    if (dup && !(await confirmBox(`“${dup.title}” is already in your library. Add another entry anyway?`, 'Add anyway'))) return;
  }
  const isNew = !books.some(x => x.id === b.id), save = $('editSave');
  save.disabled = true; save.textContent = 'Saving…';
  const old = books.find(x => x.id === b.id);
  b = logSave(old, { ...b, history: old?.history || b.history || {} }, draftCover !== undefined || (b.coverUrl || '') !== (old?.coverUrl || ''));
  try { await storeBook(b, draftCover !== undefined && !(isNew && !draftCover)); }
  catch (e) { toast('Not saved: ' + cloudError(e) + ' Your text is still here, so you can try again.', 6000); return; }
  finally { save.disabled = false; save.textContent = 'Save'; }
  if (b.shelf) lastShelf = b.shelf;
  $('editDlg').close(); render();
  toast(isNew ? `Added “${b.title}”` : 'Saved');
}

/* ---------- History ----------
   Each book carries its own log: { <id>: { at, by, act, to?, changes? } }. Entries are only ever added. */
const FIELD_NAME = { isbn: 'ISBN', title: 'Title', subtitle: 'Subtitle', authors: 'Author', publisher: 'Publisher', year: 'Year', pages: 'Pages', language: 'Language', rating: 'Rating', shelf: 'Shelf', copies: 'Copies', tags: 'Tags', description: 'Description', notes: 'My notes' };
const LONG_FIELDS = ['description', 'notes'];             // only the fact that they changed is kept, not the text
const flat = v => (Array.isArray(v) ? v.join(', ') : String(v || '')).trim();
function withLog(b, act, extra = {}) {
  const at = Date.now(), id = at.toString(36) + randomId().slice(0, 8);
  return { ...b, history: { ...b.history, [id]: { at, by: acct().name || acct().email, act, ...extra } } };
}
// What a save did to a book, written into its history.
function logSave(old, b, coverChanged) {
  if (!old) { b = withLog(b, 'added'); return isLent(b) ? withLog(b, 'lent', { to: b.lentTo || '' }) : b; }
  const changes = Object.keys(FIELD_NAME).filter(k => flat(old[k]) !== flat(b[k]))
    .map(k => LONG_FIELDS.includes(k) ? { field: k } : { field: k, from: flat(old[k]).slice(0, 120), to: flat(b[k]).slice(0, 120) });
  if (coverChanged) changes.push({ field: 'cover' });
  if (changes.length) b = withLog(b, 'edited', { changes });
  return logLent(old, b);
}
function logLent(old, b) {
  if (isLent(b)) return !isLent(old) || (old.lentTo || '') !== (b.lentTo || '') ? withLog(b, 'lent', { to: b.lentTo || '' }) : b;
  return isLent(old) ? withLog(b, 'returned', { to: old.lentTo || '' }) : b;
}
const ACTS = { added: 'Added to the library', edited: 'Edited', lent: 'Lent out', returned: 'Returned', imported: 'Imported from Google Drive', restored: 'Restored from a backup' };
const when = t => { const d = new Date(t); return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`; };
function historyOf(b) { // newest first
  const log = Object.values(b.history || {}).filter(e => e && ACTS[e.act] && e.at > 0).sort((x, y) => x.at - y.at);
  // Switching "Lent out" on and then typing the name is one event to a person, so show it once.
  const out = log.filter((e, i) => !(e.act === 'lent' && !e.to && log[i + 1]?.act === 'lent' && log[i + 1].by === e.by));
  // Books from before the history existed: show what is still known about them.
  if (isLent(b) && !out.some(e => e.act === 'lent')) out.unshift({ act: 'lent', to: b.lentTo || '', early: true });
  if (!out.some(e => e.act === 'added') && b.addedAt) out.unshift({ act: 'added', at: b.addedAt });
  return out.reverse();
}
function historyHTML(b) {
  const val = (k, v) => !v || (k === 'rating' && v === '0') ? 'none' : k === 'rating' ? '★'.repeat(Math.min(5, +v || 0)) : v;
  const change = c => c.field === 'cover' ? '<li>Cover changed</li>' : !FIELD_NAME[c.field] ? ''
    : LONG_FIELDS.includes(c.field) ? `<li>${FIELD_NAME[c.field]} changed</li>`
    : `<li>${FIELD_NAME[c.field]}: <s>${esc(val(c.field, c.from))}</s> → ${esc(val(c.field, c.to))}</li>`;
  return `<ol class="log">${historyOf(b).map(e => `<li class="${e.act}">
    <b>${e.act === 'lent' && e.to ? `Lent to ${esc(e.to)}` : e.act === 'returned' && e.to ? `Returned by ${esc(e.to)}` : ACTS[e.act]}</b>
    <small>${e.early ? 'Date not recorded' : esc(when(e.at))}${e.by ? ` · ${esc(e.by)}` : ''}</small>
    ${Array.isArray(e.changes) ? `<ul>${e.changes.map(change).join('')}</ul>` : ''}</li>`).join('')}</ol>`;
}

/* ---------- Detail ----------
   This page never scrolls: it has tabs, and whatever does not fit in a tab is turned like the pages of a book. */
let detailId = null, detailTab = '';
function openDetail(id) {
  const b = books.find(x => x.id === id); if (!b) return;
  if (id !== detailId || !$('detailDlg').open) detailTab = ''; // opens on the first tab
  detailId = id;
  const authors = b.authors || [], chip = a => `<button class="tag" data-q="${esc(a)}">${esc(a)}</button>`;
  const latin = b.latin?.title && INDIC_RE.test(b.title) ? [b.latin.title, (b.latin.authors || []).join(', ')].filter(Boolean).join(' · ') : '';
  const facts = [['Shelf', b.shelf], ['ISBN', [b.isbn, b.isbn10].filter(Boolean).join(' / ')], ['Publisher', b.publisher],
    ['Year', b.year], ['Pages', b.pages], ['Language', b.language], ['Copies', b.copies > 1 ? b.copies : ''], ['Rating', '★'.repeat(b.rating || 0)]].filter(f => f[1]);
  const about = [b.notes && `<h3>My notes</h3><p class="desc">${esc(b.notes)}</p>`, b.description && `<h3>About</h3><p class="desc">${esc(b.description)}</p>`].filter(Boolean).join('');
  const tabs = [...(about ? [['about', 'About', about]] : []),
    ['details', 'Details', `<dl class="facts"><div data-full="dTitle" hidden><dt>Title</dt><dd>${esc(b.title)}</dd></div>
      <div data-full="dSub" hidden><dt>Subtitle</dt><dd>${esc(b.subtitle)}</dd></div><div data-full="dLatin" hidden><dt>In English letters</dt><dd>${esc(latin)}</dd></div>
      ${authors.length ? `<div><dt>${authors.length > 1 ? 'Authors' : 'Author'}</dt><dd>${esc(authors.join(', '))}</dd></div>` : ''}
      ${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}
      ${(b.tags || []).length ? `<div><dt>Tags</dt><dd class="tags">${b.tags.map(t => `<button class="tag" data-q="${esc(t)}">#${esc(t)}</button>`).join('')}</dd></div>` : ''}</dl>
      ${facts.length || authors.length || (b.tags || []).length ? '' : '<p class="note none">No details yet.</p>'}`],
    ['history', 'History', historyHTML(b)]];
  if (!tabs.some(t => t[0] === detailTab)) detailTab = tabs[0][0];
  $('detailBody').innerHTML = `
    <div class="dcover"><div class="cover" data-cover="${esc(b.id)}">${coverHTML(b)}</div></div>
    <div class="dhead">
      <h3 id="dTitle">${esc(b.title)}</h3>
      ${b.subtitle ? `<p class="sub" id="dSub">${esc(b.subtitle)}</p>` : ''}
      ${latin ? `<p class="sub latin" id="dLatin">${esc(latin)}</p>` : ''}
      <div class="tags">${authors.slice(0, 2).map(chip).join('')}${authors.length > 2 ? `<button class="tag" data-tab="details">+${authors.length - 2}</button>` : ''}</div>
      ${b.rating ? `<div class="stars" aria-label="${b.rating} stars">${'★'.repeat(b.rating)}${'☆'.repeat(5 - b.rating)}</div>` : ''}
    </div>
    <div class="lentbox">${readOnly() ? `<p>${isLent(b) ? `Lent to ${esc(b.lentTo || 'someone')}` : 'On the shelf'}</p>` : `
      <label class="lentlabel" for="lentSwitch">${isLent(b) ? 'Lent to' : 'Lent out'}</label>
      ${isLent(b) ? `<form id="lentForm"><input id="lentName" aria-label="Lent to" placeholder="Who has it?" value="${esc(b.lentTo || '')}" autocomplete="off" enterkeyhint="done"><button class="btn solid">Save</button></form>` : ''}
      <span class="switch"><input type="checkbox" role="switch" id="lentSwitch" aria-label="Lent out" ${isLent(b) ? 'checked' : ''}></span>`}
    </div>
    <div class="dmain">
      <div class="dtabs" role="tablist">${tabs.map(([k, name]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="panel-${k}">${name}</button>`).join('')}</div>
      ${tabs.map(([k, , html]) => `<div class="dpanel" role="tabpanel" id="panel-${k}" aria-labelledby="tab-${k}">${html}</div>`).join('')}
    </div>
    <div class="dfoot">
      <div class="pager" id="pager"><button type="button" class="round small" data-turn="-1" aria-label="Previous page">${ico('chev')}</button><span id="pageNo" aria-live="polite"></span><button type="button" class="round small" data-turn="1" aria-label="Next page">${ico('chev')}</button></div>
      ${readOnly() ? '' : '<button type="button" class="btn danger" id="detailDelete">Delete this book</button>'}
    </div>`;
  if (!$('detailDlg').open) $('detailDlg').showModal();
  watchCovers($('detailBody'));
  // Anything cut short beside the cover is given in full under Details.
  for (const row of $('detailBody').querySelectorAll('[data-full]')) { const el = $(row.dataset.full); row.hidden = !el || el.scrollHeight <= el.clientHeight + 2; }
  showTab(detailTab);
}
function showTab(k) {
  detailTab = k;
  for (const t of $('detailBody').querySelectorAll('[role=tab]')) { const on = t.dataset.tab === k; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; }
  for (const p of $('detailBody').querySelectorAll('.dpanel')) p.hidden = p.id !== 'panel-' + k;
  turnPage(0, true);
}
// The open tab is laid out in columns exactly one page wide; turning a page moves by one column.
function turnPage(by, first) {
  const p = $('panel-' + detailTab); if (p && $('detailDlg').open) turnColumns(p, $('pager'), by, first);
}
function turnColumns(p, pager, by, first) {
  const w = p.clientWidth + PAGE_GAP, pages = Math.max(1, Math.round((p.scrollWidth + PAGE_GAP) / w));
  const n = Math.min(pages - 1, Math.max(0, (first ? 0 : +p.dataset.page || 0) + by));
  p.dataset.page = n; p.scrollLeft = n * w;
  pager.classList.toggle('one', pages < 2); pager.querySelector('span').textContent = `${n + 1} of ${pages}`;
  const [prev, next] = pager.querySelectorAll('button'); prev.disabled = n === 0; next.disabled = n === pages - 1;
}
const PAGE_GAP = 24;                                      // same as column-gap of .dpanel and #memberList
async function setLent(lent, lentTo) {
  const b = books.find(x => x.id === detailId); if (!b || readOnly()) return;
  const lock = on => $('detailBody').querySelectorAll('.lentbox input, .lentbox button').forEach(el => { el.disabled = on; });
  lock(true);
  try { await storeBook(logLent(b, { ...b, status: lent ? 'lent' : '', lentTo: lent ? lentTo : '', updatedAt: Date.now() }), false); }
  catch (e) { lock(false); if ($('lentSwitch')) $('lentSwitch').checked = isLent(b); toast('Not saved: ' + cloudError(e), 5000); return; }
  render(); if ($('detailDlg').open && detailId === b.id) { openDetail(b.id); if (lent && !lentTo) $('lentName')?.focus({ preventScroll: true }); }
  toast(!lent ? 'Marked as returned' : lentTo ? `Lent to ${lentTo}` : 'Marked as lent out');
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

/* ---------- Account + online library ----------
   One library in Firestore, owned by the first Google account that signs in; the owner invites others by
   email. firestore.rules enforces who may read or write. Books and covers are held in memory only while the
   app is open. The browser keeps just the Google session (Firebase) and display settings (theme, sort, view). */
const CFG = window.BOOKSHELF_CONFIG || {};
const APP_URL = 'https://prasunpk.github.io/bookshelf/';
const cloud = { ready: null, auth: null, fs: null, lib: null, me: null, denied: '', phase: 'loading', error: '', old: null };
const acct = () => cloud.me;                              // { uid, email, name, role: owner | edit | view, owner }
const readOnly = () => acct()?.role === 'view';
const needsLogin = () => !acct();
const verOf = b => b.updatedAt || b.addedAt || 0;
const coverVer = b => b.coverVer || (b.cover instanceof Blob ? 1 : 0);
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
async function pool(items, n, fn) { const it = items.values(); await Promise.all(Array.from({ length: n }, async () => { for (const x of it) await fn(x); })); }
const plural = n => `${n} book${n === 1 ? '' : 's'}`;

function initCloud() {
  return cloud.ready ??= (async () => {
    if (!window.FB) await loadScript('vendor/firebase.js?v=39');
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
const cloudError = e => ({
  'permission-denied': 'the library refused access. The database rules may not be published yet.',
  'resource-exhausted': 'today’s free limit is used up. It resets tomorrow.',
  'unavailable': 'no internet connection.',
  'auth/network-request-failed': 'no connection to Google.',
  'auth/invalid-credential': 'Google’s answer was not accepted. Check the Client ID belongs to the Firebase project.'
}[e.code] || (e instanceof TypeError || !navigator.onLine ? 'no internet connection.' : e.message || String(e)));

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
  cloud.me = { uid: u.uid, email: u.email, name: u.displayName || '', role, owner: cloud.lib.ownerName || 'Shared' };
}
function forget() { // drop everything held in memory
  urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); books = []; cloud.me = cloud.lib = null; view = null;
}
function show(phase, error = '') { cloud.phase = phase; cloud.error = error; applyMode(); render(); }

// Opens the app: finish a sign-in if one is under way, then load the library.
async function start() {
  show('loading');
  try {
    await initCloud();
    if (googleAnswer?.error) toast(googleAnswer.error, 5000);
    else if (googleAnswer?.token && !googleAnswer.used) {
      await FB.signInWithCredential(cloud.auth, FB.GoogleAuthProvider.credential(googleAnswer.token)); googleAnswer.used = true;
    }
    if (!cloud.auth.currentUser) { show('login'); return; }
    const role = await readLibrary(true);
    if (!role) { cloud.denied = cloud.auth.currentUser.email; await FB.signOut(cloud.auth); show('login'); return; }
    cloud.denied = ''; setAccount(role); view = null;
    await refresh();
    show('open');
  } catch (e) { forget(); show('error', cloudError(e)); return; }
  await moveOldBooks();
  if (!books.length && acct()?.role === 'owner') readyDrive()?.catch(() => {}); // iPhone only opens Google's window straight from a tap
  const p = new URLSearchParams(location.search).get('action');
  if (p && !readOnly()) { history.replaceState(null, '', location.pathname); p === 'scan' ? openScanner(handleScanned) : p === 'add' && openEdit(); }
}
async function signOutHere() {
  if (!(await confirmBox('Sign out? Your books stay safe in your online library.', 'Sign out'))) return;
  try { await FB.signOut(cloud.auth); } catch (e) { toast('Could not sign out: ' + cloudError(e), 5000); return; }
  $('setDlg').close(); forget(); show('login'); toast('Signed out');
}

/* ---------- Reading ---------- */
let view = null;                                          // what this open window has read: { ms, recent, gone }
let refreshing = null;
function refresh() { return refreshing ??= doRefresh().finally(() => { refreshing = null; }); }
async function doRefresh() {
  view ??= { ms: 0, recent: {}, gone: new Map() };
  const v = view, from = FB.Timestamp.fromMillis(Math.max(0, v.ms - 60000)); // look a minute back for late writes; `recent` skips repeats
  let last = null, changed = false;
  for (;;) {
    const parts = [FB.where('rev', '>', from), FB.orderBy('rev'), ...(last ? [FB.startAfter(last)] : []), FB.limit(500)];
    const snap = await FB.getDocs(FB.query(FB.collection(cloud.fs, 'library', 'main', 'books'), ...parts));
    if (v !== view) return;                               // signed out meanwhile
    const byId = new Map(books.map(b => [b.id, b]));
    for (const d of snap.docs) {
      const { rev, ...r } = d.data(), key = rev.valueOf(); v.ms = Math.max(v.ms, rev.toMillis());
      if (v.recent[r.id]?.key === key) continue;
      v.recent[r.id] = { key, ms: rev.toMillis() };
      const l = byId.get(r.id);
      if (r.deleted) { v.gone.set(r.id, verOf(r)); if (l) { byId.delete(r.id); dropURL(r.id); changed = true; } continue; }
      v.gone.delete(r.id);
      if (l && verOf(l) === verOf(r) && coverVer(l) === coverVer(r) && Object.keys(l.history || {}).length === Object.keys(r.history || {}).length) continue;
      const keep = l && l.cover instanceof Blob && coverVer(l) === coverVer(r);
      if (!keep) dropURL(r.id);
      byId.set(r.id, indexBook({ ...r, cover: keep ? l.cover : null })); changed = true;
    }
    books = [...byId.values()];
    last = snap.docs[snap.docs.length - 1];
    if (snap.docs.length < 500) break;
  }
  for (const id in v.recent) if (v.recent[id].ms < v.ms - 60000) delete v.recent[id];
  if (changed && cloud.phase === 'open') render();
}
// Picks up other people's changes, and changes to this account's own access, while the app is open.
async function checkForChanges() {
  if (cloud.phase !== 'open' || document.visibilityState !== 'visible' || !navigator.onLine) return;
  try {
    const was = acct(), role = await readLibrary(false);
    if (cloud.phase !== 'open' || acct() !== was) return;
    if (!role && was.role !== 'owner') {
      cloud.denied = was.email; await FB.signOut(cloud.auth); forget(); show('login'); toast('The owner has removed your access to this library', 6000); return;
    }
    if (role && role !== was.role) { setAccount(role); applyMode(); render(); }
    await refresh();
  } catch {}                                              // try again at the next check
}
// Covers are fetched when a book comes into view, and only once per visit.
const coverJobs = new Map();
function loadCover(b) {
  if (!b.coverVer || b.cover instanceof Blob) return Promise.resolve();
  const key = b.id + '@' + b.coverVer;
  if (!coverJobs.has(key)) coverJobs.set(key, (async () => {
    const s = await FB.getDoc(coverRef(b.id)), now = books.find(x => x.id === b.id);
    if (!s.exists() || !now || now.coverVer !== b.coverVer || now.cover instanceof Blob) return;
    now.cover = new Blob([s.data().data.toUint8Array()], { type: 'image/jpeg' });
    for (const ph of document.querySelectorAll(`[data-cover="${CSS.escape(b.id)}"]>.ph`)) ph.outerHTML = coverHTML(now);
  })().finally(() => coverJobs.delete(key)));
  return coverJobs.get(key);
}
const seen = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); const b = books.find(x => x.id === e.target.dataset.cover); if (b) loadCover(b).catch(() => {}); } }, { rootMargin: '400px' });
const watchCovers = root => root.querySelectorAll('[data-cover]').forEach(el => { if (el.querySelector('.ph')) seen.observe(el); });

/* ---------- Writing: nothing counts as saved until the online library has confirmed it ---------- */
// Covers live in the database, so keep them small: about 100 KB each.
async function smallCover(blob) {
  try {
    const bmp = await createImageBitmap(blob); let out = null;
    for (const [max, q] of [[700, .78], [600, .7], [480, .6], [360, .5]]) {
      const s = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
      out = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
      if (out && out.size <= 140000) break;
    }
    if (out) return out;
  } catch {}
  if (blob.size < 890000) return blob;
  throw new Error('that cover image cannot be read');
}
async function storeBook(b, withCover) {
  if (!navigator.onLine) throw new TypeError('offline');
  if (withCover) { // the picture goes first, so nobody sees a book whose cover is missing
    if (b.cover instanceof Blob) {
      b.cover = await smallCover(b.cover);
      await FB.setDoc(coverRef(b.id), { data: FB.Bytes.fromUint8Array(new Uint8Array(await b.cover.arrayBuffer())), ver: coverVer(b) });
    } else await FB.deleteDoc(coverRef(b.id));
  }
  const { _s, cover, synced, coverSynced, ...meta } = b;
  const rec = JSON.parse(JSON.stringify({ ...meta, coverVer: coverVer(b), updatedAt: verOf(b) }, (k, x) => typeof x === 'string' ? x.slice(0, 50000) : x));
  // Every field is replaced, except that history entries are added one by one: two people saving at once both stay in it.
  const { history, ...fields } = rec, data = { ...fields, deleted: FB.deleteField(), rev: FB.serverTimestamp() };
  const mask = Object.keys(data).map(k => new FB.FieldPath(k)), log = history && typeof history === 'object' ? Object.keys(history) : [];
  if (log.length) { data.history = history; mask.push(...log.map(k => new FB.FieldPath('history', k))); }
  await FB.setDoc(bookRef(b.id), data, { mergeFields: mask });
  const mine = indexBook({ ...rec, cover: cover instanceof Blob ? b.cover : null }), i = books.findIndex(x => x.id === b.id);
  if (withCover) dropURL(b.id);
  if (i >= 0) books[i] = mine; else books.push(mine);
}
async function storeMany(list, label) { // list of [book, withCover]
  let n = 0;
  await pool(list, 4, async ([b, c]) => { await storeBook(b, c); if (list.length > 5) toast(`${label} ${++n} of ${list.length}`, 60000); });
}
async function removeBooks(ids) {
  if (!navigator.onLine) throw new TypeError('offline');
  for (const part of chunks(ids, 200)) {
    const w = FB.writeBatch(cloud.fs);
    for (const id of part) { w.set(bookRef(id), { id, deleted: true, updatedAt: Date.now(), rev: FB.serverTimestamp() }); w.delete(coverRef(id)); }
    await w.commit();
    part.forEach(id => view?.gone.set(id, Date.now()));
    const gone = new Set(part); books = books.filter(b => !gone.has(b.id)); part.forEach(dropURL);
  }
}

/* ---------- Books saved on this device by earlier versions ----------
   They move into the online library, are read back to be sure, and only then is the local copy deleted. */
async function readOldBooks() {
  try {
    if (indexedDB.databases && !(await indexedDB.databases()).some(d => d.name === 'bookshelf')) return [];
    return await new Promise((res, rej) => {
      const r = indexedDB.open('bookshelf');
      r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('books')) { d.close(); res([]); return; }
        const q = d.transaction('books').objectStore('books').getAll();
        q.onsuccess = () => { d.close(); res(q.result); }; q.onerror = () => { d.close(); rej(q.error); };
      };
    });
  } catch { return []; }
}
function deleteOldStore() {
  indexedDB.deleteDatabase('bookshelf'); cloud.old = [];
  for (const k of ['account', 'name', 'cursor', 'tombstones', 'sharedLib', 'syncStatus', 'syncPending', 'driveOn', 'driveToken', 'gclient', 'lastShelf', 'lastBackup', 'scriptChecked', 'plainNamesV1', 'keepOld']) localStorage.removeItem(k);
}
async function moveOldBooks() {
  const old = cloud.old || [];
  if (!old.length) { deleteOldStore(); return; }
  const fresh = old.filter(b => b.synced !== verOf(b));   // the rest are copies the online library already gave us
  if (acct().role !== 'owner' && fresh.length) {
    if (ls.get('keepOld', false)) return;
    const add = !readOnly() && await confirmBox(`This device still has ${plural(fresh.length)} saved by an earlier version. Add them to ${acct().owner}’s library?`, 'Add them');
    if (!add) {
      if (await confirmBox(`Delete the ${plural(fresh.length)} saved on this device by an earlier version? This cannot be undone.`, 'Delete')) deleteOldStore(); else ls.set('keepOld', true);
      return;
    }
  }
  if (readOnly()) { deleteOldStore(); return; }
  try {
    const now = new Map(books.map(b => [b.id, b]));
    const move = old.filter(b => now.has(b.id) ? verOf(b) > verOf(now.get(b.id)) : !(view.gone.get(b.id) >= verOf(b)));
    if (move.length) toast(`Moving ${plural(move.length)} to your online library…`, 60000);
    await storeMany(move.map(b => [{ ...b }, b.cover instanceof Blob || now.has(b.id)]), 'Moving book');
    await pool(old, 6, async b => { // read back from the server before letting go of the local copy
      const s = await FB.getDoc(bookRef(b.id));
      if (!s.exists()) throw new Error('a book did not arrive');
      if (s.data().coverVer && !(await FB.getDoc(coverRef(b.id))).exists()) throw new Error('a cover did not arrive');
    });
    deleteOldStore(); render();
    if (move.length) toast(`${plural(move.length)} moved to your online library`, 5000);
  } catch (e) { render(); toast(`Your books are still safe on this device. Moving them failed: ${cloudError(e)} Reload to try again.`, 9000); }
}

/* ---------- Import from Google Drive ----------
   Versions before 29 kept the library in My Drive/Bookshelf (library.json + Covers). Google shows those files
   only to the client that made them, so this uses the old Drive client. It only reads; Drive is left as it is. */
const readyDrive = () => window.google?.accounts?.oauth2 ? null : loadScript('https://accounts.google.com/gsi/client');
async function driveToken() {
  if (!window.google?.accounts?.oauth2) await readyDrive();
  return new Promise((res, rej) => google.accounts.oauth2.initTokenClient({
    client_id: CFG.driveClientId, scope: 'https://www.googleapis.com/auth/drive.file',
    callback: r => r.access_token ? res(r.access_token) : rej(new Error(r.error_description || r.error || 'Google Drive access was not given')),
    error_callback: e => rej(new Error(e?.type === 'popup_closed' ? 'the Google window was closed' : e?.type === 'popup_failed_to_open' ? 'the browser blocked the Google window' : 'Google Drive did not answer'))
  }).requestAccessToken());
}
async function importFromDrive() {
  const btn = $('driveBtn'); btn.disabled = true;
  try {
    const token = await driveToken();
    const get = async path => {
      const r = await fetch('https://www.googleapis.com/drive/v3/files' + path, { headers: { Authorization: 'Bearer ' + token } });
      if (!r.ok) throw new Error('Google Drive answered with error ' + r.status); return r;
    };
    toast('Looking in Google Drive…', 60000);
    const files = []; let page = '';
    do {
      const r = await (await get(`?q=${encodeURIComponent("trashed=false and (name='library.json' or name contains 'cover-')")}&pageSize=1000&orderBy=modifiedTime desc&fields=nextPageToken,files(id,name)${page && '&pageToken=' + page}`)).json();
      files.push(...r.files); page = r.nextPageToken || '';
    } while (page);
    const found = new Map(), covers = new Map();
    for (const f of files) if (f.name.startsWith('cover-') && !covers.has(f.name)) covers.set(f.name, f.id);
    for (const f of files.filter(f => f.name === 'library.json')) // more than one copy: keep the newest version of each book
      for (const b of (await (await get(`/${f.id}?alt=media`)).json()).books || [])
        if (b?.id && b.title && !(found.has(b.id) && verOf(found.get(b.id)) >= verOf(b))) found.set(b.id, b);
    if (!found.size) { toast('No books were found in this account’s Google Drive', 6000); return; }
    const have = new Map(books.map(b => [b.id, b])), wanted = [...found.values()].filter(b => !have.has(b.id) || verOf(b) > verOf(have.get(b.id)));
    let todo = wanted.filter(b => !(view.gone.get(b.id) >= verOf(b)));
    const deleted = wanted.length - todo.length;                // deleted here since: stays deleted unless asked for
    if (!todo.length && deleted) {
      if (!(await confirmBox(`You deleted ${plural(deleted)} that ${deleted === 1 ? 'is' : 'are'} still in Google Drive. Bring ${deleted === 1 ? 'it' : 'them'} back?`, 'Bring back'))) return;
      todo = wanted;
    } else if (!todo.length) { toast(`All ${plural(found.size)} from Drive are already in your library`, 5000); return; }
    else if (!(await confirmBox(`Google Drive has ${plural(found.size)}. Import ${todo.length === found.size ? 'them' : `the ${todo.length} your library does not have yet`}?${deleted ? ` The ${deleted} you deleted will stay deleted.` : ''} Your Drive files are not changed.`, 'Import'))) return;
    let n = 0, noCover = 0;
    await pool(todo, 4, async r => {
      const { _s, cover, synced, coverSynced, ...b } = r, fid = b.coverVer && covers.get(`cover-${b.id}.jpg`);
      b.cover = fid ? await (await get(`/${fid}?alt=media`)).blob() : null;
      if (b.coverVer && !fid) noCover++;
      b.coverVer = fid ? b.coverVer : 0;
      await storeBook(withLog({ ...b, history: have.get(b.id)?.history }, 'imported'), !!fid || have.has(b.id)); toast(`Importing book ${++n} of ${todo.length}`, 60000);
    });
    toast(`${plural(n)} imported from Google Drive${noCover ? `, ${noCover} without a cover` : ''}`, 6000);
  } catch (e) { toast('Import stopped: ' + cloudError(e), 7000); } finally { btn.disabled = false; render(); }
}

/* ---------- Sharing ---------- */
function listMembers() {
  const box = $('memberList'); if (acct()?.role !== 'owner') { box.innerHTML = ''; return; }
  const people = Object.entries(cloud.lib.members).sort();
  box.innerHTML = people.length ? people.map(([m, r]) => `<div class="member" data-member="${esc(m)}"><b>${esc(m)}</b><div class="mrow">
    <select data-role aria-label="Access for ${esc(m)}"><option value="view"${r === 'view' ? ' selected' : ''}>Can view</option><option value="edit"${r === 'edit' ? ' selected' : ''}>Can edit</option></select>
    <button class="btn" data-send>Send link</button><button class="btn quiet" data-unshare>Remove</button></div></div>`).join('')
    : '<p class="note">Nobody else has access yet.</p>';
  turnMembers(0);
}
function turnMembers(by, first) { if ($('memberList').clientWidth) turnColumns($('memberList'), $('memberPager'), by, first); }
// Settings is split into tabs that each fit the screen; which ones show depends on what this login may do.
function showSetTab(k) {
  const tabs = [...$('setTabs').children];
  if (tabs.find(t => t.dataset.tab === k)?.hidden !== false) k = 'account';
  for (const t of tabs) { const on = t.dataset.tab === k; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; $('spanel-' + t.dataset.tab).hidden = !on; }
  $('setTabs').hidden = tabs.filter(t => !t.hidden).length < 2;
  turnMembers(0, true);
}
async function setMember(email, role) { // role null removes the person
  await FB.updateDoc(libRef(), new FB.FieldPath('members', email), role || FB.deleteField());
  if (role) cloud.lib.members[email] = role; else delete cloud.lib.members[email];
  listMembers();
}
async function invite() {
  const email = $('shareEmail').value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Enter their Google account email'); return; }
  if (email === acct().email.toLowerCase()) { toast('That is your own account'); return; }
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
  const a = acct(), open = cloud.phase === 'open';
  document.body.classList.toggle('readonly', readOnly());
  document.body.classList.toggle('guest', !!a && a.role !== 'owner');
  document.body.classList.toggle('login', !open);
  $('stab-share').hidden = $('dangerBox').hidden = a?.role !== 'owner';
  $('stab-backup').hidden = !open;
  $('stab-lookup').hidden = !!CFG.googleBooksKey && !ls.get('gkey', '');
  if ($('setDlg').open) showSetTab([...$('setTabs').children].find(t => t.getAttribute('aria-selected') === 'true')?.dataset.tab);
  $('driveBtn').hidden = a?.role !== 'owner';
  $('signInBtn').hidden = !!a; $('signOutBtn').hidden = !a;
  const initial = (a?.name || a?.email || '')[0]?.toUpperCase();
  $('avatar').innerHTML = initial ? esc(initial) : ico('user');
  $('acctBadge').innerHTML = initial ? esc(initial) : ico('user');
  $('acctName').textContent = a ? a.name || a.email : 'Not signed in';
  $('acctMail').textContent = a ? a.email : 'Sign in to open your library.';
  $('roleText').textContent = !a ? '' : a.role === 'owner' ? 'Your library is the same on every device where you sign in.'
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
  toast('Preparing backup…', 60000);
  try { await pool(books, 6, loadCover); } catch (e) { toast('Backup stopped: ' + cloudError(e), 5000); return; }
  const out = [];
  for (const b of books) {
    const { _s, cover, ...rec } = b;
    if (cover instanceof Blob) rec.coverData = await blobToDataURL(cover);
    out.push(rec);
  }
  const blob = new Blob([JSON.stringify({ app: 'bookshelf', version: 1, exportedAt: new Date().toISOString(), books: out })], { type: 'application/json' });
  await saveFile(blob, `bookshelf-backup-${stamp()}.json`);
  toast('Backup ready');
}
async function exportCsv() {
  const cols = ['title', 'subtitle', 'authors', 'isbn', 'publisher', 'year', 'pages', 'language', 'lentOut', 'lentTo', 'shelf', 'copies', 'rating', 'tags', 'notes'];
  const cell = v => { v = Array.isArray(v) ? v.join('; ') : String(v ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const csv = '\ufeff' + [cols.join(','), ...books.map(b => cols.map(c => cell(c === 'lentOut' ? (isLent(b) ? 'yes' : '') : c === 'lentTo' && !isLent(b) ? '' : b[c])).join(','))].join('\n');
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
      if (coverData) rec.cover = await dataURLToBlob(coverData);
      recs.push([withLog({ ...rec, history: { ...rec.history, ...cur?.history } }, 'restored'), !!coverData]); cur ? updated++ : added++;
    }
    recs.forEach(([r]) => { r.coverVer = r.cover instanceof Blob ? r.coverVer || verOf(r) || 1 : 0; });
    await storeMany(recs, 'Restoring book'); render();
    toast(`Restored: ${added} added, ${updated} updated`, 3500);
  } catch (e) { render(); toast('Could not restore everything: ' + cloudError(e), 6000); }
}
/* ---------- Events ---------- */
let qT;
$('q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { ui.q = e.target.value; shown = PAGE; render(); }, 60); });
for (const id of ['chips', 'sidenav']) $(id).addEventListener('click', e => { const c = e.target.closest('[data-filter]'); if (!c) return; ui.lent = c.dataset.filter === 'lent'; shown = PAGE; render(); });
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
const openSettings = () => { if (acct()?.role === 'owner') readyDrive()?.catch(() => {}); listMembers(); $('gkey').value = ls.get('gkey', ''); $('setDlg').showModal(); showSetTab('account'); };
for (const id of ['navSettings', 'sideSettings', 'avatar']) $(id).addEventListener('click', openSettings);
// major.minor (commit). The minor number is the ?v= app.js was loaded with; version.js supplies the published commit.
const MAJOR = 1;
$('appVersion').textContent = `Version ${MAJOR}.${new URL(document.currentScript.src).searchParams.get('v')}` + (window.BUILD_SHA ? ` (${window.BUILD_SHA.slice(0, 7)})` : '');
for (const id of ['sideAbout', 'setAbout']) $(id).addEventListener('click', () => $('aboutDlg').showModal());
$('aboutClose').addEventListener('click', () => $('aboutDlg').close());
$('emptyScan').addEventListener('click', () => openScanner(handleScanned));
$('emptyAdd').addEventListener('click', () => openEdit());
$('themeToggle').addEventListener('click', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; ls.set('theme', t); applyTheme(t); });

$('scanClose').addEventListener('click', stopScanner);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('scanDlg').hidden) stopScanner(); });
$('scanFile').addEventListener('change', e => { scanFromPhoto(e.target.files[0]); e.target.value = ''; });
$('scanManual').addEventListener('click', () => {
  stopScanner();
  if ($('editDlg').open) { showEditTab('book'); $('f_isbn').focus(); return; }
  openEdit();
});

$('editForm').addEventListener('submit', saveEdit);
$('editCancel').addEventListener('click', () => $('editDlg').close());
$('lookupBtn').addEventListener('click', () => runLookup($('f_isbn').value));
$('f_isbn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runLookup($('f_isbn').value); } });
$('editScan').addEventListener('click', () => openScanner(code => { $('f_isbn').value = code; runLookup(code); }));
$('f_lent').addEventListener('change', updateLentRow);
$('f_title').addEventListener('input', () => { if (!(draftCover instanceof Blob) && !draftCoverUrl && !(editing.cover instanceof Blob)) updateCoverPreview(); });
$('coverCam').addEventListener('change', e => { setCoverFile(e.target.files[0]); e.target.value = ''; });
$('coverPick').addEventListener('change', e => { setCoverFile(e.target.files[0]); e.target.value = ''; });
$('coverLinkBtn').addEventListener('click', () => { $('coverLinkRow').hidden = !$('coverLinkRow').hidden; if (!$('coverLinkRow').hidden) $('coverLink').focus(); });
$('coverLinkUse').addEventListener('click', async () => {
  const u = $('coverLink').value.trim();
  if (!/^https?:\/\//i.test(u)) { toast('Paste a link that starts with https://'); return; }
  $('coverLinkUse').disabled = true;
  const c = await fetchCover([u]);   // keeps a copy on the phone when the site allows it
  if (c.blob) draftCover = c.blob; else { draftCover = null; draftCoverUrl = u; }
  $('coverLinkUse').disabled = false; $('coverLinkRow').hidden = true; $('coverLink').value = ''; updateCoverPreview();
});
$('coverRemove').addEventListener('click', () => { draftCover = null; draftCoverUrl = ''; updateCoverPreview(); });
async function deleteBook(b, btn) {
  if (!(await confirmBox(`Delete “${b.title}” from your library? It disappears for everyone, on every device.`, 'Delete'))) return;
  btn.disabled = true;
  try { await removeBooks([b.id]); } catch (e) { toast('Not deleted: ' + cloudError(e), 5000); return; } finally { btn.disabled = false; }
  if ($('editDlg').open) $('editDlg').close(); if ($('detailDlg').open) $('detailDlg').close();
  render(); toast(`Deleted “${b.title}”`);
}
$('deleteBtn').addEventListener('click', e => deleteBook(editing, e.currentTarget));

$('detailClose').addEventListener('click', () => $('detailDlg').close());
$('detailEdit').addEventListener('click', () => { const b = books.find(x => x.id === detailId); $('detailDlg').close(); openEdit(b); });
$('detailBody').addEventListener('click', e => {
  if (e.target.id === 'detailDelete') { const b = books.find(x => x.id === detailId); if (b) deleteBook(b, e.target); return; }
  const tab = e.target.closest('[data-tab]'); if (tab) { showTab(tab.dataset.tab); return; }
  const turn = e.target.closest('[data-turn]'); if (turn) { turnPage(+turn.dataset.turn); return; }
  const t = e.target.closest('[data-q]'); if (t) { $('detailDlg').close(); $('q').value = ui.q = t.dataset.q; ui.lent = false; render(); window.scrollTo(0, 0); return; }
});
$('editTabs').addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) showEditTab(t.dataset.tab); });
$('setTabs').addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) showSetTab(t.dataset.tab); });
$('memberPager').addEventListener('click', e => { const t = e.target.closest('[data-turn]'); if (t) turnMembers(+t.dataset.turn); });
new ResizeObserver(() => turnMembers(0)).observe($('memberList'));
for (const [box, show] of [['detailBody', showTab], ['editTabs', showEditTab], ['setTabs', showSetTab]]) $(box).addEventListener('keydown', e => { // arrow keys: between tabs when a tab is focused
  const tabs = [...$(box).querySelectorAll('[role=tab]:not([hidden])')], i = tabs.indexOf(e.target), d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (i < 0 || !d) return;
  const t = tabs[(i + d + tabs.length) % tabs.length]; show(t.dataset.tab); t.focus(); e.preventDefault();
});
$('detailBody').addEventListener('input', e => { if (e.target.id === 'lentName') $('lentForm').classList.toggle('dirty', e.target.value.trim() !== e.target.defaultValue); });
let swipe = null; // swipe left or right to turn the page
$('detailBody').addEventListener('touchstart', e => { swipe = e.touches.length === 1 && e.target.closest('.dpanel') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
$('detailBody').addEventListener('touchend', e => {
  if (!swipe) return;
  const x = e.changedTouches[0].clientX - swipe[0], y = e.changedTouches[0].clientY - swipe[1]; swipe = null;
  if (Math.abs(x) > 40 && Math.abs(x) > 1.5 * Math.abs(y)) turnPage(x < 0 ? 1 : -1);
}, { passive: true });
new ResizeObserver(() => { if ($('detailDlg').open) turnPage(0); }).observe($('detailBody'));
$('detailBody').addEventListener('change', e => { if (e.target.id === 'lentSwitch') setLent(e.target.checked, ''); });
$('detailBody').addEventListener('submit', e => { e.preventDefault(); setLent(true, $('lentName').value.trim()); });

$('setClose').addEventListener('click', () => $('setDlg').close());
$('gkey').addEventListener('change', e => ls.set('gkey', e.target.value.trim()));
$('exportJson').addEventListener('click', exportJson);
$('exportCsv').addEventListener('click', exportCsv);
$('importFile').addEventListener('change', e => { importJson(e.target.files[0]); e.target.value = ''; });
$('wipeBtn').addEventListener('click', async () => {
  if (!books.length) return;
  if (!(await confirmBox(`Delete all ${plural(books.length)} from your library, for everyone, on every device? Save a backup first if you may want them back.`, 'Delete all'))) return;
  try { await removeBooks(books.map(b => b.id)); toast('All books deleted'); } catch (e) { toast('Not all deleted: ' + cloudError(e), 5000); }
  render();
});
// Close sheets by tapping the dimmed backdrop.
for (const id of ['detailDlg', 'setDlg', 'aboutDlg']) $(id).addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });

for (const id of ['signInBtn', 'emptySignIn']) $(id).addEventListener('click', signIn);
$('emptyRetry').addEventListener('click', start);
$('driveBtn').addEventListener('click', importFromDrive);
$('emptyDrive').addEventListener('click', importFromDrive);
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
addEventListener('visibilitychange', checkForChanges);
addEventListener('online', () => cloud.phase === 'error' ? start() : checkForChanges());
setInterval(checkForChanges, 60000);

/* ---------- Boot ---------- */
(async () => {
  applyTheme(document.documentElement.dataset.theme || 'dark');
  cloud.old = await readOldBooks();
  await start();
  try { await navigator.storage?.persist?.(); } catch {}   // protects the sign-in from automatic clean-up
})();
}
