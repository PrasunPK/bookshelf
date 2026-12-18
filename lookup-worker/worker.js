/* Bookshelf lookup helper — a Cloudflare Worker (free plan: 100,000 requests/day).
   GET /lookup?isbn=978...  -> { title, latinTitle, authors, latinAuthors, publisher, image, source }
   (title/authors in the book's own script when a listing has it, e.g. Bengali)
   GET /img?u=<image url>   -> the image, with CORS headers so the app can keep a copy offline
   It searches the web (DuckDuckGo, then Bing) for the ISBN, prefers Indian bookshop pages,
   and reads their title / author / publisher / cover from the page's metadata. */

const ALLOWED_ORIGINS = ['https://prasunpk.github.io', 'http://localhost:8765'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// Bookshops whose pages describe books well, best first.
const SHOPS = ['baatighar.com', 'rokomari.com', 'boichitro.in', 'bookswagon.com', 'sapnaonline.com',
  'kitabay.com', 'crossword.in', 'bookchor.com', 'abebooks.com'];

export default {
  async fetch(req) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET', 'Vary': 'Origin'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    try {
      if (url.pathname === '/lookup') {
        const isbn = (url.searchParams.get('isbn') || '').replace(/[^0-9X]/gi, '');
        if (!/^(\d{9}[\dX]|\d{13})$/i.test(isbn)) return json({ error: 'bad isbn' }, 400, cors);
        const cache = caches.default, key = new Request('https://cache.bookshelf/v2/lookup/' + isbn);
        const hit = await cache.match(key); if (hit) return withCors(hit, cors);
        const data = await lookup(isbn);
        const res = json(data, 200, { 'Cache-Control': `public, max-age=${data.title ? 2592000 : 600}` });
        await cache.put(key, res.clone());
        return withCors(res, cors);
      }
      if (url.pathname === '/debug') { // shows what each search engine sends this worker
        const isbn = (url.searchParams.get('isbn') || '9789350203552').replace(/\D/g, '');
        const out = {};
        for (const [name, u, parse] of SEARCHES) {
          const r = await fetchPage(u(isbn)); const t = r.text;
          const res = parse(t, isbn);
          out[name] = { status: r.status, bytes: t.length, results: res.length, withIsbn: res.filter(x => (x.title + x.snippet + x.url).includes(isbn)).length,
            top: res.slice(0, 6).map(x => x.title.slice(0, 70) + ' | ' + x.url.slice(0, 70)), head: res.length ? '' : t.slice(0, 300) };
        }
        return json(out, 200, cors);
      }
      if (url.pathname === '/img') {
        const u = new URL(url.searchParams.get('u') || '');
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return json({ error: 'bad url' }, 400, cors);
        const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept': 'image/*' }, cf: { cacheTtl: 2592000 } });
        const type = r.headers.get('content-type') || '';
        if (!r.ok || !type.startsWith('image/')) return json({ error: 'not an image' }, 404, cors);
        const len = +(r.headers.get('content-length') || 0); if (len > 5e6) return json({ error: 'too big' }, 413, cors);
        return new Response(r.body, { headers: { ...cors, 'Content-Type': type, 'Cache-Control': 'public, max-age=2592000' } });
      }
      return json({ ok: true, usage: '/lookup?isbn=...' }, 200, cors);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500, cors);
    }
  }
};

const json = (d, s, h) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...h } });
function withCors(res, cors) { const r = new Response(res.body, res); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; }

// Follows redirects by hand and keeps cookies, because some sites (Yahoo) bounce a visitor
// through a cookie check before showing results.
async function fetchPage(u, ms = 8000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  const jar = new Map();
  try {
    for (let hop = 0; hop < 8; hop++) {
      const headers = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'en-IN,en;q=0.9,bn;q=0.8' };
      if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      const r = await fetch(u, { signal: c.signal, redirect: 'manual', headers });
      const sc = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : (r.headers.get('set-cookie') || '').split(/,(?=\s*[^;=\s]+=)/);
      for (const line of sc) { const m = String(line).match(/^\s*([^=;\s]+)=([^;]*)/); if (m) jar.set(m[1], m[2]); }
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) { u = new URL(loc, u).toString(); continue; }
      return { status: r.status, text: await r.text() };
    }
    return { status: 'too many redirects', text: '' };
  } catch (e) { return { status: 'ERR ' + (e && e.message || e), text: '' }; } finally { clearTimeout(t); }
}
async function get(u, ms) { const r = await fetchPage(u, ms); return r.status === 200 ? r.text : ''; }

const latin = s => /[A-Za-z]/.test(s) && !/[\u0900-\u0DFF]/.test(s);
const native = s => /[\u0900-\u0DFF]/.test(s);
async function lookup(isbn) {
  let results = [];
  for (const [, u, parse] of SEARCHES) { results = parse(await get(u(isbn)), isbn); if (results.some(r => (r.title + r.snippet + r.url).includes(isbn))) break; }
  // keep results that are about this ISBN (mention it) or come from a known bookshop
  results = results.filter(r => (r.title + ' ' + r.snippet + ' ' + r.url).includes(isbn) || SHOPS.some(s => host(r.url).endsWith(s)));
  const rank = r => { const i = SHOPS.findIndex(s => host(r.url).endsWith(s)); return i < 0 ? 50 : i; };
  results.sort((a, b) => rank(a) - rank(b));
  const cands = results.map(r => ({ ...parseSnippet(r), url: r.url }));
  // read up to 3 bookshop pages for cover, publisher and cleaner names
  let fetched = 0;
  for (const r of results) {
    if (fetched >= 3 || rank(r) >= 50) break;
    fetched++;
    const p = parsePage(await get(r.url), r.url);
    if (p.title || p.image) cands.unshift({ ...p, url: r.url, page: true });
  }
  const pick = (f, pref) => { for (const c of cands) { const v = f(c); if (v && (!pref || pref(v))) return v; } return ''; };
  const latinTitle = pick(c => c.title, latin);
  const nativeTitle = pick(c => c.title, native);
  const latinAuthors = pick(c => c.authors?.length ? c.authors : '', a => latin(a.join(' '))) || [];
  const nativeAuthors = pick(c => c.authors?.length ? c.authors : '', a => native(a.join(' '))) || [];
  const out = {
    isbn,
    title: nativeTitle || latinTitle || pick(c => c.title), latinTitle: nativeTitle ? latinTitle : '',
    authors: nativeAuthors.length ? nativeAuthors : latinAuthors.length ? latinAuthors : pick(c => c.authors?.length ? c.authors : '') || [],
    latinAuthors: nativeAuthors.length ? latinAuthors : [],
    publisher: pick(c => c.publisher, native) || pick(c => c.publisher), pages: pick(c => c.pages),
    image: pick(c => c.image), source: ''
  };
  out.source = (cands.find(c => c.title === out.title) || {}).url || '';
  if (!out.image && out.title) out.image = await imageSearch(isbn, out.latinTitle || out.title);
  return out;
}
// Bing image search for a cover when no bookshop page gave one.
async function imageSearch(isbn, title) {
  try {
    const html = await get(`https://www.bing.com/images/search?q=${isbn}&form=HDRSC2`);
    const imgs = [...html.matchAll(/class="iusc"[^>]*\sm="([^"]+)"/g)].slice(0, 20).map(m => {
      try { return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')); } catch { return null; }
    }).filter(Boolean);
    const words = title.toLowerCase().split(/\W+/).filter(w => w.length > 3);
    const good = imgs.find(x => (x.murl + x.purl).includes(isbn)) || imgs.find(x => SHOPS.some(s => host(x.purl).endsWith(s)))
      || imgs.find(x => words.some(w => (x.t || '').toLowerCase().includes(w)));
    return good ? good.murl : '';
  } catch { return ''; }
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const decode = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&rarr;/g, '→').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function parseDDG(html) {
  const out = [];
  for (const block of html.split(/class="result__a"/).slice(1)) {
    if (out.length >= 12) break;
    const href = (block.match(/href="([^"]+)"/) || [])[1]; if (!href) continue;
    let u = decode(href);
    const q = u.match(/[?&]uddg=([^&]+)/); if (q) u = decodeURIComponent(q[1]);
    if (u.startsWith('//')) u = 'https:' + u;
    if (/duckduckgo\.com\/y\.js|ad_provider/.test(u)) continue;
    const title = decode((block.match(/>([\s\S]*?)<\/a>/) || [])[1]);
    const snippet = decode((block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/) || [])[1]);
    out.push({ url: u, title, snippet });
  }
  return out;
}
// Bing links go through bing.com/ck/a?...&u=a1<base64url of the real address>
function unwrapBing(href) {
  try {
    const u = new URL(href); if (!/bing\.com$/.test(u.hostname)) return href;
    const b = (u.searchParams.get('u') || '').replace(/^a1/, '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b + '==='.slice((b.length + 3) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  } catch { return href; }
}
// Bing's RSS output is plain XML and is served to scripts more readily than the HTML page.
function parseBingRss(xml) {
  const out = [];
  for (const item of xml.split(/<item>/).slice(1)) {
    if (out.length >= 12) break;
    const tag = t => decode(((item.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1] || '').replace(/^<!\[CDATA\[|\]\]>$/g, ''));
    const url = tag('link'); if (!/^https?:/.test(url)) continue;
    out.push({ url, title: tag('title'), snippet: tag('description') });
  }
  return out;
}
// Bing sends cloud servers unrelated results, so Yahoo and DuckDuckGo go first.
const SEARCHES = [
  ['yahoo', isbn => `https://search.yahoo.com/search?p=${isbn}`, x => parseYahoo(x)],
  ['ddg-lite', isbn => `https://lite.duckduckgo.com/lite/?q=${isbn}`, x => parseDDGLite(x)],
  ['boichitro', isbn => `https://boichitro.in/isbn/${isbn}/`, (x, isbn) => parseBoichitro(x, isbn)],
  ['bing', isbn => `https://www.bing.com/search?q=${isbn}&setlang=en-IN&cc=IN&mkt=en-IN`, x => parseBing(x)]
];
SEARCHES.splice(2, 0, ['ddg', isbn => `https://html.duckduckgo.com/html/?q=${isbn}`, x => parseDDG(x)]);
// BoiChitro has a page per ISBN that links to the book's product page.
function parseBoichitro(html, isbn) {
  const best = new Map();
  for (const m of html.matchAll(/<a[^>]+href="(https:\/\/boichitro\.in\/product\/[^"?#]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    // a link's text can run the Bengali and English titles together: split them
    const title = decode(m[2].replace(/<\/(h\d|span|div|p)>/g, ' | ')).replace(/([\u0980-\u09FF\u0966-\u096F])(?=[A-Za-z])/g, '$1 | ');
    if (!title || /^(quick view|add to cart|read more)$/i.test(title)) continue;
    if ((best.get(m[1]) || '').length < title.length) best.set(m[1], title);
  }
  return [...best].slice(0, 3).flatMap(([url, title]) => title.split(' | ').map(t => t.trim()).filter(Boolean).map(t => ({ url, title: t, snippet: isbn })));
}
function parseYahoo(html) {
  const out = [];
  for (const b of html.split(/<div class="dd [^"]*algo/).slice(1)) {
    if (out.length >= 12) break;
    let url = (b.match(/RU=([^/]+)\//) || [])[1];
    url = url ? decodeURIComponent(url) : decode((b.match(/<a[^>]+href="(https?:[^"]+)"/) || [])[1] || '');
    if (!/^https?:/.test(url) || /yahoo\.(com|uservoice)/.test(host(url))) continue;
    out.push({ url, title: decode((b.match(/<h3[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || ''),
      snippet: decode((b.match(/<div class="compText[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '') });
  }
  return out;
}
function parseDDGLite(html) {
  const out = [];
  for (const b of html.split(/<a[^>]+class=['"]result-link['"]/).slice(1)) {
    if (out.length >= 12) break;
    const href = (b.match(/href=['"]([^'"]+)['"]/) || [])[1] || '';
    let url = decode(href); const uddg = url.match(/[?&]uddg=([^&]+)/); if (uddg) url = decodeURIComponent(uddg[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    if (!/^https?:/.test(url)) continue;
    out.push({ url, title: decode((b.match(/>([\s\S]*?)<\/a>/) || [])[1] || ''),
      snippet: decode((b.match(/class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/) || [])[1] || '') });
  }
  return out;
}
function parseBing(html) {
  const out = [];
  for (const block of html.split(/<li class="b_algo"/).slice(1)) {
    if (out.length >= 12) break;
    const m = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!m) continue;
    out.push({ url: unwrapBing(decode(m[1])), title: decode(m[2]), snippet: decode((block.match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1]) });
  }
  return out;
}

const metaTag = (html, name) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
  const tag = (html.match(re) || [])[0]; if (!tag) return '';
  return decode((tag.match(/content=["']([^"']*)["']/i) || [])[1] || '');
};
function parsePage(html, url) {
  if (!html) return {};
  const r = { title: '', authors: [], publisher: '', image: '', pages: 0 };
  // JSON-LD Book / Product
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let d; try { d = JSON.parse(m[1].trim()); } catch { continue; }
    const items = [].concat(d['@graph'] || d).flat();
    for (const it of items) {
      const t = [].concat(it['@type'] || []);
      if (!t.some(x => /Book|Product/i.test(x))) continue;
      r.title ||= decode(it.name);
      const a = [].concat(it.author || []).map(x => decode(typeof x === 'string' ? x : x?.name)).filter(Boolean);
      if (a.length && !r.authors.length) r.authors = a;
      r.publisher ||= decode(typeof it.publisher === 'string' ? it.publisher : it.publisher?.name || '');
      const img = [].concat(it.image || [])[0]; r.image ||= typeof img === 'string' ? img : img?.url || '';
      r.pages ||= +it.numberOfPages || 0;
    }
  }
  const ogt = metaTag(html, 'og:title') || decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  r.title ||= ogt;
  r.image ||= metaTag(html, 'og:image') || metaTag(html, 'twitter:image');
  const desc = metaTag(html, 'og:description') || metaTag(html, 'description');
  const s = parseSnippet({ url, title: r.title, snippet: desc });
  if (s.title) r.title = s.title;
  if (!r.authors.length && s.authors.length) r.authors = s.authors;
  r.publisher ||= s.publisher;
  if (r.image && r.image.startsWith('//')) r.image = 'https:' + r.image;
  if (r.image && r.image.startsWith('/')) r.image = new URL(r.image, url).href;
  return r;
}
// Turn a search-result / page title into { title, authors, publisher }.
function parseSnippet({ url, title, snippet }) {
  const h = host(url); title = decode(title); snippet = decode(snippet);
  const r = { title: '', authors: [], publisher: '' };
  let t = title.replace(/\s*(\.\.\.|…)\s*/g, ' … ').trim();
  t = t.replace(/^\d{10,13}\s*[:|-]\s*/, '');                                   // "9789350203552: Title"
  t = t.replace(/^Buy\s+/i, '').replace(/\s+(Book\s+)?Online\b.*$/i, '');
  // drop a trailing " - Amazon" / " | BookScouter.com" style site name
  const site = h.split('.')[0];
  t = t.replace(new RegExp(`\\s*[-|–:]\\s*[^-|–:]*${site}[^-|–:]*$`, 'i'), '').trim();
  if (/\|\|/.test(t)) {                                                          // BoiChitro: "Title || Author || বাংলা || লেখক"
    const p = t.split('||').map(x => x.trim()).filter(Boolean);
    r.title = p[0]; if (p[1] && !/…$/.test(p[1])) r.authors = [p[1]];
  } else {
    let m = t.match(/^(.+?)\s*[:\-–]?\s+by\s+(.+)$/i);                            // "Title : by Author", "Title - by Author (Author"
    if (m) { r.title = m[1]; r.authors = [m[2]]; }
    else if ((m = t.match(/^(.+?)\s+[-–]\s+(.+)$/))) { r.title = m[1]; r.authors = [m[2]]; } // "Title - Author"
    else r.title = t;
  }
  let m = snippet.match(/^(.+?), by (.+?), Published by (.+?),/);                 // Baatighar description
  if (m) { if (!r.title) r.title = m[1]; if (!r.authors.length) r.authors = [m[2]]; r.publisher = m[3]; }
  m = snippet.match(/\(([^()]*(Prakashan|Publish|Publication|Press|প্রকাশন)[^()]*)\)/i); if (m && !r.publisher) r.publisher = m[1].trim();
  const clean = x => x.replace(/\s*….*$/, '').replace(/\s*\((Author|Editor|Translator)[^)]*\)?.*$/i, '').replace(/[\s:,;|-]+$/, '').trim();
  r.title = clean(r.title);
  r.authors = r.authors.map(clean).flatMap(a => a.split(/\s+(?:and|And|&)\s+|,\s*/)).map(x => x.trim()).filter(a => a && a.length < 60 && !/\d{6}/.test(a));
  if (/^\d+$/.test(r.title) || r.title.length < 2 || (r.title.toLowerCase().includes(site) && r.title.split(/\s+/).length <= 2)) r.title = '';
  return r;
}
